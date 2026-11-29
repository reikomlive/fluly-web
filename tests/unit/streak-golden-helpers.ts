import { activityFromMap, reconcile, stateFromLegacy, summarize, summaryToMap, emptyStreakState, stateToMap, type StreakCalendar, type StreakMap, type StreakState } from '../../src/lib/domain/streak';
import { streakDateKey } from '../../src/lib/domain/streak';

/** The golden values were produced by the real Dart engine with TZ=UTC, so the calendar here is UTC. */
export const utcCalendar: StreakCalendar = {
	weekday: (i) => (i.getUTCDay() === 0 ? 7 : i.getUTCDay()),
	dateKey: (i) => streakDateKey(i.getUTCFullYear(), i.getUTCMonth() + 1, i.getUTCDate()),
	endOfDayUtc(d) {
		const [y, m, dd] = d.split('-').map(Number);
		return new Date(Date.UTC(y, m - 1, dd + 1));
	}
};

export interface Chain {
	name: string;
	legacy?: { storedStreak: number; lastActive: string; longest: number; tz: string };
	steps: Array<{ now: string; tz: string; activities: StreakMap[] }>;
}

/** Sorted-key JSON so Dart and JS key order do not matter. */
export const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

export function runChain(c: Chain) {
	let state: StreakState = c.legacy ? stateFromLegacy({ storedStreak: c.legacy.storedStreak, lastActive: new Date(c.legacy.lastActive), longest: c.legacy.longest, timeZoneId: c.legacy.tz, calendar: utcCalendar }) : emptyStreakState();
	return c.steps.map((s) => {
		const now = new Date(s.now);
		const r = reconcile({ state, activities: s.activities.map(activityFromMap), now, timeZoneId: s.tz, calendar: utcCalendar });
		state = r.state;
		const summary = summarize({ state, now, timeZoneId: s.tz, calendar: utcCalendar });
		return {
			state: stateToMap(state),
			events: r.events.map((e) => ({ type: e.type, localDate: e.localDate, value: e.value ?? null })),
			summary: summaryToMap(summary),
			calendarWeekPracticed: summary.calendarWeekPracticed,
			calendarWeek: summary.calendarWeek.map((d) => ({ date: d.localDate, status: d.status }))
		};
	});
}
