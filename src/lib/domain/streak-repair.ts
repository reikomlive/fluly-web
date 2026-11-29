// Port of StreakTracker.repairWithCoins and StreakTracker.planRestDay (streak_tracker.dart:228-430): the decision part of the two
// Firestore transactions. Pure; the backend applies the returned writes inside one transaction (Backend.runStreakAction).
// Paths (same as Flutter): users/{uid}/streakState/current, streakDays/{date}, streakRepairs/{date}, streakEvents/{type}_{date}, users/{uid} (merge).
import { STREAK_CONFIG, deviceCalendar, dayToMap, planRestDay, repair, stateFromLegacy, stateFromMap, stateToMap, type StreakCalendar, type StreakMap, type StreakState } from './streak';
import { readDate } from './streak-sync';

export interface StreakActionWrites {
	days: Array<{ id: string; data: StreakMap }>;
	events: Array<{ id: string; data: StreakMap }>;
	repairs: Array<{ id: string; data: StreakMap }>;
	state: StreakMap;
	/** merge: true; null when users/{uid} is not written. */
	user: StreakMap | null;
}

export interface ActionPlan<T> {
	result: T;
	writes: StreakActionWrites;
}

export interface RepairResult {
	state: StreakState;
	/** What the repair cost: 0 for Premium, repairCoinCost otherwise. */
	cost: number;
	/** The wallet balance after the repair. */
	coinsLeft: number;
	isPremium: boolean;
}

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** repairWithCoins: null when the transaction decides nothing may be written (too few coins, or the repair is not allowed). */
export function planRepair(a: { stateDoc: StreakMap | null; userDoc: StreakMap | null; fallback: StreakState; now: Date; timeZoneId: string }): ActionPlan<RepairResult> | null {
	const userData = a.userDoc ?? {};
	const current = a.stateDoc ? stateFromMap(a.stateDoc) : a.fallback;
	const wallet = record(userData.wallet);
	const coins = typeof wallet.coins === 'number' ? wallet.coins : 0;
	// Repairs are a Premium perk; everyone else pays with earned coins.
	const isPremium = userData.isPremium === true;
	const cost = isPremium ? 0 : STREAK_CONFIG.repairCoinCost;
	if (coins < cost) return null;
	const repaired = repair({ state: current, now: a.now, timeZoneId: a.timeZoneId, paymentConfirmed: true, comebackChallengeCompleted: false });
	const completed = repaired.events.find((e) => e.type === 'repairCompleted');
	if (!completed) return null;
	const day = repaired.state.records[completed.localDate];
	return {
		result: { state: repaired.state, cost, coinsLeft: coins - cost, isPremium },
		writes: {
			days: [{ id: day.localDate, data: dayToMap(day) }],
			repairs: [{ id: day.localDate, data: { localDate: day.localDate, coinsSpent: cost, createdAt: { $serverTimestamp: true } } }],
			events: repaired.events.map((e) => ({
				id: `${e.type}_${e.localDate}`,
				data: { eventType: e.type === 'repairStarted' ? 'streak_repair_started' : 'streak_repair_completed', localDate: e.localDate, coinsSpent: cost, timeZoneId: a.timeZoneId, createdAt: { $serverTimestamp: true } }
			})),
			state: { ...stateToMap(repaired.state), version: 2, updatedAt: { $serverTimestamp: true } },
			user: {
				wallet: { ...wallet, coins: coins - cost },
				streakDays: repaired.state.current,
				longestStreak: repaired.state.longest,
				streakPrevious: 0,
				lastActiveDate: repaired.state.lastActiveDate,
				streakRepairDeadline: { $delete: true },
				streakUpdatedAt: { $serverTimestamp: true }
			}
		}
	};
}

/** planRestDay: null when the rules reject the day (in the past, already practiced, or already two rest days that week). */
export function planRestDayWrite(a: {
	stateDoc: StreakMap | null;
	userDoc: StreakMap | null;
	localDate: string;
	today: string;
	timeZoneId: string;
	fallbackUserStreak: number;
	fallbackLastLogin: Date | null;
	calendar?: StreakCalendar;
}): ActionPlan<StreakState> | null {
	const cal = a.calendar ?? deviceCalendar;
	const userData = a.userDoc ?? {};
	const latest = a.stateDoc
		? stateFromMap(a.stateDoc)
		: stateFromLegacy({
				storedStreak: typeof userData.streakDays === 'number' ? Math.trunc(userData.streakDays) : a.fallbackUserStreak,
				lastActive: readDate(userData.lastLoginDate) ?? a.fallbackLastLogin,
				longest: typeof userData.longestStreak === 'number' ? Math.trunc(userData.longestStreak) : 0,
				timeZoneId: a.timeZoneId,
				calendar: cal
			});
	const plan = planRestDay({ state: latest, localDate: a.localDate, today: a.today, timeZoneId: a.timeZoneId });
	if (plan.state === latest) return null;
	return {
		result: plan.state,
		writes: {
			days: [{ id: a.localDate, data: dayToMap(plan.state.records[a.localDate]) }],
			events: [],
			repairs: [],
			state: { ...stateToMap(plan.state), version: 2, updatedAt: { $serverTimestamp: true } },
			user: null
		}
	};
}
