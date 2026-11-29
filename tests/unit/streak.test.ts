import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STREAK_CONFIG, activityFromMap, deviceCalendar, emptyStreakState, qualifies, reconcile, stateFromLegacy, stateFromMap, stateToMap, streakCoinsEarned, summarize } from '../../src/lib/domain/streak';
import { canon, runChain, utcCalendar, type Chain } from './streak-golden-helpers';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/streak-golden.json', import.meta.url), 'utf8')) as { chains: Array<Chain & { golden: Array<{ current: number; status: string; sha: string }> }> };

describe('streak engine matches the real Dart StreakEngine', () => {
	for (const chain of fixture.chains) {
		it(`${chain.name}: every step (state, events, summary, week)`, () => {
			const mine = runChain(chain);
			expect(mine.length).toBe(chain.golden.length);
			mine.forEach((m, i) => {
				const g = chain.golden[i];
				expect({ step: i, current: m.state.current, status: m.summary.status }).toEqual({ step: i, current: g.current, status: g.status });
				expect({ step: i, sha: createHash('sha256').update(canon(m)).digest('hex') }).toEqual({ step: i, sha: g.sha });
			});
		});
	}
});

describe('streak rules (spot checks of the documented behaviour)', () => {
	const act = (iso: string, xp = 20, completed = false) => activityFromMap({ id: `${Date.parse(iso)}_lessonRead`, localDate: iso.slice(0, 10), startedAtUtc: iso, timeZoneId: 'UTC', activity: 'lessonRead', xpEarned: xp, completedLesson: completed });
	const run = (state = emptyStreakState(), iso: string, activities = [act(iso)]) => reconcile({ state, activities, now: new Date(iso), timeZoneId: 'UTC', calendar: utcCalendar });

	it('qualifies on a completed lesson or 10 XP, not on less', () => {
		expect(qualifies(act('2026-01-05T10:00:00Z', 9))).toBe(false);
		expect(qualifies(act('2026-01-05T10:00:00Z', 10))).toBe(true);
		expect(qualifies(act('2026-01-05T10:00:00Z', 0, true))).toBe(true);
	});
	it('first activity starts a streak, the next day extends it, a second activity the same day does not', () => {
		let r = run(undefined, '2026-01-05T10:00:00Z');
		expect([r.state.current, r.events.map((e) => e.type)]).toEqual([1, ['extended']]);
		r = run(r.state, '2026-01-05T18:00:00Z');
		expect(r.state.current).toBe(1);
		r = run(r.state, '2026-01-06T09:00:00Z');
		expect(r.state.current).toBe(2);
	});
	it('milestone 3 grants a freeze and a missed day then spends it', () => {
		let s = emptyStreakState();
		for (const d of ['05', '06', '07']) s = run(s, `2026-01-${d}T10:00:00Z`).state;
		expect(s.freezeInventory).toBe(1);
		const r = run(s, '2026-01-09T10:00:00Z'); // 8th missed
		expect(r.events.map((e) => e.type)).toContain('freezeUsed');
		expect(r.state.records['2026-01-08'].status).toBe('freeze');
		expect(r.state.current).toBe(4);
	});
	it('an uncovered gap breaks the streak and opens a 48 hour repair window', () => {
		let s = emptyStreakState();
		s = run(s, '2026-01-05T10:00:00Z').state;
		const r = run(s, '2026-01-08T10:00:00Z');
		expect(r.events.map((e) => e.type)).toEqual(['broken']);
		expect(r.state).toMatchObject({ current: 1, previousStreak: 1, firstMissedDate: '2026-01-06' });
		expect(r.state.repairDeadlineUtc?.toISOString()).toBe('2026-01-09T00:00:00.000Z');
	});
	it('activities older than 48 hours or more than 5 minutes in the future are rejected', () => {
		const now = '2026-01-10T12:00:00Z';
		const old = act('2026-01-07T11:00:00Z');
		const future = act('2026-01-10T12:06:00Z');
		const r = reconcile({ state: emptyStreakState(), activities: [old, future], now: new Date(now), timeZoneId: 'UTC', calendar: utcCalendar });
		expect(r.events.map((e) => e.type)).toEqual(['activityRejected', 'activityRejected']);
		expect(r.state.current).toBe(0);
	});
	it('coins: 5 per extended day plus 2 per milestone day', () => {
		expect(streakCoinsEarned([{ type: 'extended', localDate: 'x', value: 3 }, { type: 'milestone', localDate: 'x', value: 3 }, { type: 'freezeUsed', localDate: 'x' }])).toBe(5 + 6);
	});
	it('state map round trip and the legacy floor', () => {
		const s = run(undefined, '2026-01-05T10:00:00Z').state;
		expect(canon(stateToMap(stateFromMap(stateToMap(s))))).toBe(canon(stateToMap(s)));
		const l = stateFromLegacy({ storedStreak: 12, lastActive: new Date('2026-01-04T10:00:00Z'), longest: 5, timeZoneId: 'UTC', calendar: utcCalendar });
		expect([l.current, l.longest, l.lastActiveDate]).toEqual([12, 12, '2026-01-04']);
	});
	it('summarize reports at risk until today is practiced, then safe', () => {
		const s = run(undefined, '2026-01-05T10:00:00Z').state;
		const next = new Date('2026-01-06T08:00:00Z');
		expect(summarize({ state: reconcile({ state: s, activities: [], now: next, timeZoneId: 'UTC', calendar: utcCalendar }).state, now: next, timeZoneId: 'UTC', calendar: utcCalendar }).status).toBe('atRisk');
		expect(summarize({ state: s, now: new Date('2026-01-05T11:00:00Z'), timeZoneId: 'UTC', calendar: utcCalendar }).status).toBe('safeToday');
	});
	it('the default calendar uses the device-local day', () => {
		const d = new Date(2026, 0, 5, 23, 30);
		expect(deviceCalendar.dateKey(d, 'x')).toBe('2026-01-05');
		expect(deviceCalendar.endOfDayUtc('2026-01-05', 'x').getTime()).toBe(new Date(2026, 0, 6).getTime());
	});
});
void STREAK_CONFIG;

describe('alternating writers (Flutter writes "CET", web writes "Europe/Paris")', () => {
	// The engine keeps the timezone id only as a label: every date decision goes through the device calendar. This proves it on the
	// real scenarios: the same chain, with the id flipping between the two formats each step, gives identical streak outcomes.
	const strip = (v: unknown): unknown => {
		if (Array.isArray(v)) return v.map(strip);
		if (v && typeof v === 'object') {
			return Object.fromEntries(
				Object.entries(v as Record<string, unknown>)
					.filter(([k]) => k !== 'timeZoneId' && k !== 'lastTimeZoneChangeDate')
					.map(([k, x]) => [k, strip(x)])
			);
		}
		return v;
	};
	const flip = (c: Chain): Chain => ({
		...c,
		legacy: c.legacy ? { ...c.legacy, tz: 'CET' } : undefined,
		steps: c.steps.map((s, i) => {
			const tz = i % 2 === 0 ? 'CET' : 'Europe/Paris';
			return { ...s, tz, activities: s.activities.map((a) => ({ ...a, timeZoneId: tz })) };
		})
	});
	const same = (c: Chain): Chain => ({ ...c, legacy: c.legacy ? { ...c.legacy, tz: 'CET' } : undefined, steps: c.steps.map((s) => ({ ...s, tz: 'CET', activities: s.activities.map((a) => ({ ...a, timeZoneId: 'CET' })) })) });

	for (const chain of fixture.chains) {
		it(`${chain.name}: streak, freezes, grace, repair window and events do not depend on the id format`, () => {
			const a = runChain(flip(chain));
			const b = runChain(same(chain));
			expect(canon(strip(a))).toBe(canon(strip(b)));
		});
	}

	it('the only visible effect is the recorded change date (one per platform switch)', () => {
		const day = (d: number) => new Date(Date.UTC(2026, 2, d, 10));
		const act = (d: number, tz: string) => activityFromMap({ id: `${d}_${tz}`, localDate: `2026-03-${String(d).padStart(2, '0')}`, startedAtUtc: day(d).toISOString(), timeZoneId: tz, activity: 'lessonRead', xpEarned: 20, completedLesson: false });
		let s = emptyStreakState();
		const changes: Array<string | null> = [];
		for (let d = 1; d <= 6; d++) {
			const tz = d % 2 === 1 ? 'CET' : 'Europe/Paris';
			s = reconcile({ state: s, activities: [act(d, tz)], now: day(d), timeZoneId: tz, calendar: utcCalendar }).state;
			changes.push(s.lastTimeZoneChangeDate);
		}
		expect(s.current).toBe(6);
		// each platform switch records a change date, and nothing else about the streak moves
		expect(changes).toEqual(['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06']);
	});
});
