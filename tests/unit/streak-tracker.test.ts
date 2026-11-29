import { describe, expect, it } from 'vitest';
import { utcCalendar } from './streak-golden-helpers';
import { StreakTracker, pendingKey, stateKey, type StreakUser } from '../../src/lib/features/streak/streak-tracker';
import { MemoryPrefs } from '../../src/lib/storage/prefs';
import { planStreakSync } from '../../src/lib/domain/streak-sync';
import { emptyStreakState, stateToMap } from '../../src/lib/domain/streak';
import type { Backend } from '../../src/lib/firebase/backend';

const user: StreakUser = { uid: 'u1', streakDays: 0, lastLoginDate: null };

/** A tiny in-memory stand-in for the two documents the transaction touches. */
function memoryBackend() {
	const mem = { state: null as Record<string, unknown> | null, userDoc: {} as Record<string, unknown>, txs: 0, writes: [] as unknown[], fail: false };
	const backend = {
		async runStreakTransaction(_uid: string, plan: Parameters<Backend['runStreakTransaction']>[1]) {
			if (mem.fail) throw new Error('offline');
			const p = plan(mem.state ? structuredClone(mem.state) : null, structuredClone(mem.userDoc));
			if (p.writes) {
				mem.txs++;
				mem.writes.push(p.writes);
				mem.state = JSON.parse(JSON.stringify(p.writes.state));
				for (const [k, v] of Object.entries(p.writes.user)) mem.userDoc[k] = v;
			}
			return p.state;
		}
	} as unknown as Backend;
	return { mem, backend };
}

const clock = (iso: string) => {
	let t = Date.parse(iso);
	return { now: () => new Date(t), advance: (ms: number) => (t += ms) };
};

describe('StreakTracker', () => {
	it('records an activity locally first, syncs it, and clears the pending queue', async () => {
		const prefs = new MemoryPrefs();
		const { mem, backend } = memoryBackend();
		const c = clock('2026-03-10T10:00:00Z');
		const tr = new StreakTracker({ prefs, backend: async () => backend, now: c.now, timeZoneId: () => 'UTC', calendar: utcCalendar });
		const r = await tr.record(user, 'flashcardReview', { xpEarned: 12 });
		expect(r).toEqual({ streakIncremented: true, newStreak: 1, firstActivityToday: true });
		expect(prefs.getStringList(pendingKey('u1'))!.length).toBe(1); // queued before the network answers
		await tr.lastSync;
		expect(prefs.getStringList(pendingKey('u1'))).toEqual([]);
		expect(JSON.parse(prefs.getString(stateKey('u1'))!).current).toBe(1);
		expect(prefs.getInt('streak_days')).toBe(1);
		expect(prefs.getString('streak_last_login')).toBe('2026-03-10');
		expect(mem.txs).toBe(1);
		expect(mem.userDoc).toMatchObject({ streakDays: 1, longestStreak: 1, lastActiveDate: '2026-03-10', lastStreakActivity: 'flashcardReview', wallet: { coins: 5 } });
	});

	it('does not count activity under the XP minimum, and a second session the same day changes no streak', async () => {
		const prefs = new MemoryPrefs();
		const { mem, backend } = memoryBackend();
		const c = clock('2026-03-10T10:00:00Z');
		const tr = new StreakTracker({ prefs, backend: async () => backend, now: c.now, timeZoneId: () => 'UTC', calendar: utcCalendar });
		expect((await tr.record(user, 'flashcardReview', { xpEarned: 9 })).streakIncremented).toBe(false);
		expect(prefs.getStringList(pendingKey('u1'))).toBeNull();
		await tr.record(user, 'flashcardReview', { xpEarned: 12 });
		await tr.lastSync;
		c.advance(3 * 3600e3);
		const again = await tr.record(user, 'flashcardReview', { xpEarned: 30 });
		await tr.lastSync;
		expect(again).toEqual({ streakIncremented: false, newStreak: 1, firstActivityToday: false });
		expect((mem.state as { current: number }).current).toBe(1);
	});

	it('offline: keeps the queue, and summary() later sends it and returns the synced state', async () => {
		const prefs = new MemoryPrefs();
		const { mem, backend } = memoryBackend();
		mem.fail = true;
		const c = clock('2026-03-10T10:00:00Z');
		const tr = new StreakTracker({ prefs, backend: async () => backend, now: c.now, timeZoneId: () => 'UTC', calendar: utcCalendar });
		await tr.record(user, 'lessonRead', { completedLesson: true });
		await tr.lastSync;
		expect(prefs.getStringList(pendingKey('u1'))!.length).toBe(1);
		const offline = await tr.summary(user); // sync fails: local summary
		expect(offline.current).toBe(1);
		mem.fail = false;
		const s = await tr.summary(user);
		expect(s).toMatchObject({ current: 1, status: 'safeToday' });
		expect(prefs.getStringList(pendingKey('u1'))).toEqual([]);
		expect(mem.txs).toBe(1);
	});

	it('survives a second tracker (a reload): state comes from the stored key', async () => {
		const prefs = new MemoryPrefs();
		const { backend } = memoryBackend();
		const c = clock('2026-03-10T10:00:00Z');
		const mk = () => new StreakTracker({ prefs, backend: async () => backend, now: c.now, timeZoneId: () => 'UTC', calendar: utcCalendar });
		await mk().record(user, 'lessonRead', { completedLesson: true });
		c.advance(24 * 3600e3);
		const r = await mk().record(user, 'lessonRead', { completedLesson: true });
		expect(r.newStreak).toBe(2);
	});
});

describe('planStreakSync', () => {
	const base = { pending: [], now: new Date('2026-03-10T10:00:00Z'), timeZoneId: 'UTC', fallbackUserStreak: 0, fallbackLastLogin: null, calendar: utcCalendar };
	it('writes nothing when the stored state exists, nothing is pending and nothing changed', () => {
		const stored = stateToMap({ ...emptyStreakState(), timeZoneId: 'UTC' });
		expect(planStreakSync({ ...base, stateDoc: stored, userDoc: {} }).writes).toBeNull();
	});
	it('creates the state document when it does not exist yet, from the legacy fields as a floor', () => {
		const p = planStreakSync({ ...base, stateDoc: null, userDoc: { streakDays: 6, longestStreak: 9, lastLoginDate: { seconds: Date.parse('2026-03-09T20:00:00Z') / 1000, nanoseconds: 0 } } });
		expect(p.state).toMatchObject({ current: 6, longest: 9, lastActiveDate: '2026-03-09' });
		expect(p.writes?.state).toMatchObject({ version: 2, current: 6 });
		expect(p.writes?.user.streakRepairDeadline).toEqual({ $delete: true });
	});
});
