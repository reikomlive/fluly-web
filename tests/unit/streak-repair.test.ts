import { describe, expect, it } from 'vitest';
import golden from './fixtures/streak-repair-golden.json';
import { canon, utcCalendar } from './streak-golden-helpers';
import { planRepair, planRestDayWrite } from '../../src/lib/domain/streak-repair';
import { planRestDay, reconcile, repair, stateFromMap, stateToMap, type StreakMap, type StreakState } from '../../src/lib/domain/streak';
import { StreakTracker, type StreakUser } from '../../src/lib/features/streak/streak-tracker';
import { MemoryPrefs } from '../../src/lib/storage/prefs';
import type { Backend } from '../../src/lib/firebase/backend';

// The golden values come from the real Dart engine (tests/unit/fixtures/streak-repair-golden.dart.txt, run with TZ=UTC).
const G = golden as unknown as Record<string, any>;
const broken = stateFromMap(G.broken as StreakMap);
const at = (iso: string) => new Date(iso);
const doRepair = (state: StreakState, now: string, paid = true) => repair({ state, now: at(now), timeZoneId: 'UTC', paymentConfirmed: paid, comebackChallengeCompleted: false });
const shape = (r: { state: StreakState; events: Array<{ type: string; localDate: string }> }) => canon({ state: stateToMap(r.state), events: r.events.map((e) => ({ type: e.type, localDate: e.localDate })) });

describe('StreakEngine.repair matches the Dart engine', () => {
	it.each([
		['repairOk', '2026-03-08T10:00:00Z', true],
		['repairLate', '2026-03-10T00:00:01Z', true],
		['repairUnpaid', '2026-03-08T10:00:00Z', false]
	] as const)('%s', (name, now, paid) => {
		expect(shape(doRepair(broken, now, paid))).toBe(canon(G[name]));
	});

	it('repair after starting again adds the new run to the old one, and a second repair is refused', () => {
		const again = stateFromMap(G.again as StreakMap);
		const r = doRepair(again, '2026-03-08T11:00:00Z');
		expect(shape(r)).toBe(canon(G.repairAfterRestart));
		const twice = doRepair(r.state, '2026-03-08T12:00:00Z');
		expect(shape(twice)).toBe(canon(G.repairTwice));
		expect(twice.events.map((e) => e.type)).toEqual(['repairRejected']);
	});
});

describe('StreakEngine.planRestDay matches the Dart engine', () => {
	it('accepts and rejects the same days (two a week, never today or the past)', () => {
		let state = stateFromMap(G.restStart as StreakMap);
		for (const step of G.rest as Array<{ date: string; accepted: boolean; state: StreakMap }>) {
			const p = planRestDay({ state, localDate: step.date, today: '2026-03-10', timeZoneId: 'UTC' });
			expect(p.state !== state, step.date).toBe(step.accepted);
			state = p.state;
			expect(canon(stateToMap(state)), step.date).toBe(canon(step.state));
		}
		expect((G.rest as Array<{ accepted: boolean }>).map((s) => s.accepted)).toEqual([false, false, true, true, true, false, true, true, false]);
	});
});

describe('planRepair (the write plan of repairWithCoins)', () => {
	const stateDoc = G.broken as StreakMap;
	const now = at('2026-03-08T10:00:00Z');
	const run = (userDoc: StreakMap | null, doc: StreakMap | null = stateDoc, n = now) => planRepair({ stateDoc: doc, userDoc, fallback: broken, now: n, timeZoneId: 'UTC' });

	it('spends 50 coins, writes the repair day, the repair record, two events, the state and the legacy fields', () => {
		const p = run({ wallet: { coins: 120, currency: 'USD' }, isPremium: false })!;
		expect(p.result).toMatchObject({ cost: 50, coinsLeft: 70, isPremium: false });
		expect(p.result.state).toMatchObject({ current: 6, longest: 6, previousStreak: 0, repaired: true });
		expect(p.writes.days).toEqual([{ id: '2026-03-07', data: expect.objectContaining({ status: 'repair', localDate: '2026-03-07' }) }]);
		expect(p.writes.repairs).toEqual([{ id: '2026-03-07', data: { localDate: '2026-03-07', coinsSpent: 50, createdAt: { $serverTimestamp: true } } }]);
		expect(p.writes.events.map((e) => e.id)).toEqual(['repairStarted_2026-03-07', 'repairCompleted_2026-03-07']);
		expect(p.writes.events[1].data).toMatchObject({ eventType: 'streak_repair_completed', coinsSpent: 50, timeZoneId: 'UTC' });
		expect(p.writes.state).toMatchObject({ version: 2, current: 6, repaired: true });
		expect(p.writes.user).toMatchObject({ wallet: { coins: 70, currency: 'USD' }, streakDays: 6, longestStreak: 6, streakPrevious: 0, lastActiveDate: '2026-03-05', streakRepairDeadline: { $delete: true } });
	});

	it('is free for Premium and does not need coins', () => {
		const p = run({ wallet: { coins: 0 }, isPremium: true })!;
		expect(p.result).toMatchObject({ cost: 0, coinsLeft: 0, isPremium: true });
		expect(p.writes.repairs[0].data.coinsSpent).toBe(0);
	});

	it('writes nothing with 49 coins, no wallet, after the window, when already repaired, or when no streak was broken', () => {
		expect(run({ wallet: { coins: 49 } })).toBeNull();
		expect(run({})).toBeNull();
		expect(run(null)).toBeNull();
		expect(run({ wallet: { coins: 500 } }, stateDoc, at('2026-03-10T00:00:01Z'))).toBeNull();
		const done = doRepair(broken, '2026-03-08T10:00:00Z').state;
		expect(run({ wallet: { coins: 500 } }, stateToMap(done))).toBeNull();
		expect(run({ wallet: { coins: 500 } }, stateToMap({ ...broken, previousStreak: 0 }))).toBeNull();
	});

	it('uses the local state when no document exists yet', () => {
		expect(planRepair({ stateDoc: null, userDoc: { wallet: { coins: 50 } }, fallback: broken, now, timeZoneId: 'UTC' })?.result.coinsLeft).toBe(0);
	});
});

describe('planRestDayWrite', () => {
	const start = G.restStart as StreakMap;
	const plan = (localDate: string, stateDoc: StreakMap | null = start) => planRestDayWrite({ stateDoc, userDoc: null, localDate, today: '2026-03-10', timeZoneId: 'UTC', fallbackUserStreak: 0, fallbackLastLogin: null, calendar: utcCalendar });
	it('writes the rest day, the state and nothing else', () => {
		const p = plan('2026-03-12')!;
		expect(p.writes.days).toEqual([{ id: '2026-03-12', data: expect.objectContaining({ status: 'rest' }) }]);
		expect(p.writes.user).toBeNull();
		expect(p.writes.events).toEqual([]);
		expect(p.writes.repairs).toEqual([]);
		expect(p.writes.state).toMatchObject({ version: 2, restDayDates: ['2026-03-12'] });
	});
	it('refuses today, the past and a third day in one week; accepts the same day again and a day in the next week', () => {
		expect(plan('2026-03-10')).toBeNull();
		expect(plan('2026-03-09')).toBeNull();
		const two = { ...start, restDayDates: ['2026-03-12', '2026-03-13'] };
		expect(plan('2026-03-14', two)).toBeNull();
		expect(plan('2026-03-12', two)).not.toBeNull();
		expect(plan('2026-03-16', two)).not.toBeNull();
	});
	it('starts from the legacy fields when there is no state document', () => {
		const p = planRestDayWrite({ stateDoc: null, userDoc: { streakDays: 3, longestStreak: 9, lastLoginDate: { seconds: Date.parse('2026-03-09T10:00:00Z') / 1000, nanoseconds: 0 } }, localDate: '2026-03-12', today: '2026-03-10', timeZoneId: 'UTC', fallbackUserStreak: 0, fallbackLastLogin: null, calendar: utcCalendar })!;
		expect(p.result).toMatchObject({ current: 3, longest: 9, lastActiveDate: '2026-03-09' });
	});
});

describe('StreakTracker.repairWithCoins and planRestDay', () => {
	const user: StreakUser = { uid: 'u1', streakDays: 0, lastLoginDate: null };
	function memory(userDoc: StreakMap, state: StreakMap | null) {
		const mem = { state, userDoc, repairs: [] as unknown[], fail: false, runs: 0 };
		const backend = {
			async runStreakAction(_uid: string, plan: Parameters<Backend['runStreakAction']>[1]) {
				if (mem.fail) throw new Error('offline');
				const p = plan(mem.state ? structuredClone(mem.state) : null, structuredClone(mem.userDoc));
				if (!p) return null;
				mem.runs++;
				mem.state = JSON.parse(JSON.stringify(p.writes.state));
				mem.repairs.push(...p.writes.repairs);
				if (p.writes.user) for (const [k, v] of Object.entries(p.writes.user)) mem.userDoc[k] = v;
				return p.result;
			}
		} as unknown as Backend;
		return { mem, backend };
	}
	const mk = (backend: Backend, nowIso: string) => new StreakTracker({ prefs: new MemoryPrefs(), backend: async () => backend, now: () => new Date(nowIso), timeZoneId: () => 'UTC', calendar: utcCalendar });

	it('repairs inside the window, caches the new state and reports the wallet', async () => {
		const { mem, backend } = memory({ wallet: { coins: 60 } }, G.broken);
		const tr = mk(backend, '2026-03-08T10:00:00Z');
		const r = await tr.repairWithCoins(user);
		expect(r).toMatchObject({ cost: 50, coinsLeft: 10 });
		expect(tr.cachedStreak).toBe(6);
		expect(mem.repairs.length).toBe(1);
		expect((mem.userDoc.wallet as { coins: number }).coins).toBe(10);
		// a second tap finds the repair done and spends nothing
		expect(await tr.repairWithCoins(user)).toBeNull();
		expect((mem.userDoc.wallet as { coins: number }).coins).toBe(10);
	});

	it('returns null without writing for too few coins, an expired window and an offline backend', async () => {
		let { mem, backend } = memory({ wallet: { coins: 10 } }, G.broken);
		expect(await mk(backend, '2026-03-08T10:00:00Z').repairWithCoins(user)).toBeNull();
		expect(mem.runs).toBe(0);
		({ mem, backend } = memory({ wallet: { coins: 100 } }, G.broken));
		expect(await mk(backend, '2026-03-10T00:00:01Z').repairWithCoins(user)).toBeNull();
		({ mem, backend } = memory({ wallet: { coins: 100 } }, G.broken));
		mem.fail = true;
		expect(await mk(backend, '2026-03-08T10:00:00Z').repairWithCoins(user)).toBeNull();
	});

	it('plans rest days: two a week, the third is refused without touching the backend', async () => {
		const { mem, backend } = memory({}, G.restStart);
		const tr = mk(backend, '2026-03-10T12:00:00Z');
		expect(await tr.planRestDay(user, new Date(2026, 2, 12))).toBe(true);
		expect(await tr.planRestDay(user, new Date(2026, 2, 13))).toBe(true);
		expect(mem.runs).toBe(2);
		expect(await tr.planRestDay(user, new Date(2026, 2, 14))).toBe(false);
		expect(mem.runs).toBe(2);
		expect((mem.state as { restDayDates: string[] }).restDayDates).toEqual(['2026-03-12', '2026-03-13']);
		expect(await tr.planRestDay(user, new Date(2026, 2, 10))).toBe(false);
	});

	it('a planned rest day protects a missed day: the streak survives', async () => {
		const { mem, backend } = memory({}, G.restStart);
		await mk(backend, '2026-03-10T12:00:00Z').planRestDay(user, new Date(2026, 2, 11));
		const r = reconcile({ state: stateFromMap(mem.state as StreakMap), activities: [], now: at('2026-03-12T09:00:00Z'), timeZoneId: 'UTC', calendar: utcCalendar });
		expect(r.state.current).toBe(1);
		expect(r.state.records['2026-03-11'].status).toBe('rest');
		expect(r.events.map((e) => e.type)).toEqual([]);
	});
});
