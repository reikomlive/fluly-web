import { describe, expect, it } from 'vitest';
import { utcCalendar } from './streak-golden-helpers';
import { StreakTracker, pendingKey, stateKey, type StreakUser } from '../../src/lib/features/streak/streak-tracker';
import { MemoryPrefs } from '../../src/lib/storage/prefs';
import { guestStreakDays } from '../../src/lib/domain/guest';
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
		expect(prefs.getString('streak_days_owner')).toBe('u1');
		expect(guestStreakDays(prefs)).toBe(0); // after sign-out the guest Journey does not show this account's streak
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

describe('StreakTracker daily reminder (showDailyReminder)', () => {
	const make = (iso: string, u: StreakUser = user) => {
		const prefs = new MemoryPrefs();
		const events: Array<{ id: string; data: Record<string, unknown> }> = [];
		const backend = { async logStreakReminderEvent(_uid: string, id: string, data: Record<string, unknown>) { events.push({ id, data }); } } as unknown as Backend;
		const c = clock(iso);
		const tr = new StreakTracker({ prefs, backend: async () => backend, now: c.now, timeZoneId: () => 'UTC', calendar: utcCalendar });
		return { prefs, events, tr, u };
	};
	const flush = () => new Promise((r) => setTimeout(r, 0));

	it('shows at most twice a day, counts under the Flutter keys and logs sent events', async () => {
		const { prefs, events, tr } = make('2026-03-10T10:00:00Z');
		expect(tr.dailyReminder(user)).not.toBeNull();
		expect(tr.dailyReminder(user)).not.toBeNull();
		expect(tr.dailyReminder(user)).toBeNull();
		await flush();
		expect(prefs.getString('streak_reminder_date_u1')).toBe('2026-03-10');
		expect(prefs.getInt('streak_reminder_count_u1')).toBe(2);
		expect(events.map((e) => e.id)).toEqual(['reminder_sent_2026-03-10_1', 'reminder_sent_2026-03-10_2']);
		expect(events[0].data).toEqual({ eventType: 'streak_reminder_sent', localDate: '2026-03-10', ordinal: 1, timeZoneId: 'UTC' });
	});

	it('logs opened with the same ordinal and starts a new count on a new day', async () => {
		const prefs = new MemoryPrefs();
		prefs.setString('streak_reminder_date_u1', '2026-03-09');
		prefs.setInt('streak_reminder_count_u1', 2);
		const { events, tr } = make('2026-03-10T10:00:00Z');
		const t2 = new StreakTracker({ prefs, backend: async () => ({ async logStreakReminderEvent(_u: string, id: string, data: Record<string, unknown>) { events.push({ id, data }); } }) as unknown as Backend, now: () => new Date('2026-03-10T10:00:00Z'), timeZoneId: () => 'UTC', calendar: utcCalendar });
		void tr;
		const r = t2.dailyReminder(user);
		expect(r).not.toBeNull();
		r!.opened();
		await flush();
		expect(events.map((e) => e.id)).toEqual(['reminder_sent_2026-03-10_1', 'reminder_opened_2026-03-10_1']);
		expect(prefs.getInt('streak_reminder_count_u1')).toBe(1);
	});

	it('shows nothing when the person already practiced today (last login or local record)', async () => {
		const a = make('2026-03-10T10:00:00Z');
		expect(a.tr.dailyReminder({ ...user, lastLoginDate: new Date('2026-03-10T01:00:00Z') })).toBeNull();
		expect(a.prefs.getString('streak_reminder_date_u1')).toBeNull();
		const b = make('2026-03-10T10:00:00Z');
		const r = await b.tr.record(user, 'flashcardReview', { xpEarned: 12 });
		expect(r.firstActivityToday).toBe(true);
		expect(b.tr.dailyReminder(user)).toBeNull();
	});

	it('carries the cached streak for the message', () => {
		const prefs = new MemoryPrefs();
		const st = { ...emptyStreakState(), current: 5, timeZoneId: "UTC" };
		prefs.setString(stateKey('u1'), JSON.stringify(stateToMap(st as never)));
		const tr = new StreakTracker({ prefs, backend: async () => ({ async logStreakReminderEvent() {} }) as unknown as Backend, now: () => new Date('2026-03-10T10:00:00Z'), timeZoneId: () => 'UTC', calendar: utcCalendar });
		expect(tr.dailyReminder(user)?.streakDays).toBe(5);
	});
});

describe('guestStreakDays', () => {
	it('is 0 when the cached streak belongs to an account, and the stored value when nothing says whose it is (Flutter Web)', () => {
		const prefs = new MemoryPrefs();
		expect(guestStreakDays(prefs)).toBe(0);
		prefs.setInt('streak_days', 6);
		expect(guestStreakDays(prefs)).toBe(6);
		prefs.setString('streak_days_owner', 'u1');
		expect(guestStreakDays(prefs)).toBe(0);
	});
});
