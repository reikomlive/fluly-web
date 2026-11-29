// Port of StreakTracker._syncPending's transaction body (streak_tracker.dart:711-840): given the documents read inside the
// transaction, decide what to write. Pure; the backend applies the returned writes in one Firestore transaction.
// Paths (same as Flutter): users/{uid}/streakState/current, users/{uid}/streakDays/{date}, users/{uid}/streakEvents/{id}, users/{uid} (merge).
// Placeholders: {$serverTimestamp:true}, {$timestamp:iso}, {$delete:true}; the backend turns them into Firestore values.
import { STREAK_CONFIG, deviceCalendar, dayToMap, emptyStreakState, reconcile, stateFromLegacy, stateFromMap, stateToMap, streakCoinsEarned, summarize, summaryToMap, type StreakActivityEvent, type StreakCalendar, type StreakEventType, type StreakMap, type StreakState } from './streak';

export interface StreakWrites {
	days: Array<{ id: string; data: StreakMap }>;
	events: Array<{ id: string; data: StreakMap }>;
	state: StreakMap;
	/** merge: true */
	user: StreakMap;
}

export interface SyncPlan {
	state: StreakState;
	/** null: nothing changed, so nothing is written (Dart: `!shouldWriteState`). */
	writes: StreakWrites | null;
}

const ANALYTICS_NAME: Record<StreakEventType, string> = {
	extended: 'streak_extended',
	freezeUsed: 'streak_freeze_used',
	graceUsed: 'streak_grace_used',
	broken: 'streak_broken',
	milestone: 'streak_milestone',
	repairStarted: 'streak_repair_started',
	repairCompleted: 'streak_repair_completed',
	repairRejected: 'streak_repair_rejected',
	activityRejected: 'streak_activity_rejected'
};

/** _readDate: Timestamp (as {seconds, nanoseconds}), Date or ISO string. */
export function readDate(v: unknown): Date | null {
	if (v instanceof Date) return v;
	if (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number') {
		const t = v as { seconds: number; nanoseconds?: number };
		return new Date(t.seconds * 1000 + Math.floor((t.nanoseconds ?? 0) / 1e6));
	}
	if (typeof v === 'string') {
		const t = Date.parse(v);
		return Number.isNaN(t) ? null : new Date(t);
	}
	return null;
}

const canonJson = (v: unknown) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

export function planStreakSync(a: {
	stateDoc: StreakMap | null;
	userDoc: StreakMap | null;
	pending: StreakActivityEvent[];
	now: Date;
	timeZoneId: string;
	fallbackUserStreak: number;
	fallbackLastLogin: Date | null;
	calendar?: StreakCalendar;
	/**
	 * true (default, Flutter today): the transaction credits the earned coins to users/{uid}.wallet itself.
	 * false (PUBLIC_WALLET_FUNCTION): no wallet write; the streak and milestone events are marked `walletClaim: true` and the
	 * Supabase `wallet` function credits them (action streak_claim). Required once backend-patches/firestore-wallet-lock.patch is deployed.
	 */
	creditCoins?: boolean;
}): SyncPlan {
	const creditCoins = a.creditCoins ?? true;
	const cal = a.calendar ?? deviceCalendar;
	const userData = a.userDoc ?? {};
	const wallet = userData.wallet as { coins?: unknown } | undefined;
	const oldState = a.stateDoc
		? stateFromMap(a.stateDoc)
		: stateFromLegacy({
				storedStreak: typeof userData.streakDays === 'number' ? Math.trunc(userData.streakDays) : a.fallbackUserStreak,
				lastActive: readDate(userData.lastLoginDate) ?? a.fallbackLastLogin,
				longest: typeof userData.longestStreak === 'number' ? Math.trunc(userData.longestStreak) : 0,
				timeZoneId: a.timeZoneId,
				calendar: cal
			});
	const reconciled = reconcile({ state: oldState, activities: a.pending, now: a.now, timeZoneId: a.timeZoneId, calendar: cal });
	const newState = reconciled.state;
	const latestEvent = a.pending.length === 0 ? null : [...a.pending].sort((x, y) => x.startedAtUtc.getTime() - y.startedAtUtc.getTime()).at(-1)!;
	const shouldWriteState = a.stateDoc === null || a.pending.length > 0 || canonJson(stateToMap(oldState)) !== canonJson(stateToMap(newState));
	if (!shouldWriteState) return { state: newState, writes: null };

	const days: StreakWrites['days'] = [];
	for (const [date, rec] of Object.entries(newState.records)) {
		const before = oldState.records[date];
		if (!before || canonJson(dayToMap(before)) !== canonJson(dayToMap(rec))) days.push({ id: rec.localDate, data: dayToMap(rec) });
	}
	const events: StreakWrites['events'] = [];
	for (const e of reconciled.events) {
		if (e.type === 'activityRejected') continue;
		const value = e.value === undefined ? '' : `_${e.value}`;
		events.push({
			id: `${e.type}_${e.localDate}${value}`,
			data: {
				eventType: ANALYTICS_NAME[e.type],
				localDate: e.localDate,
				...(e.value !== undefined ? { value: e.value } : {}),
				timeZoneId: a.timeZoneId,
				...(!creditCoins && (e.type === 'extended' || e.type === 'milestone') ? { walletClaim: true } : {}),
				createdAt: { $serverTimestamp: true }
			}
		});
	}
	const state: StreakMap = {
		...stateToMap(newState),
		version: 2,
		summary: summaryToMap(summarize({ state: newState, now: a.now, timeZoneId: a.timeZoneId, calendar: cal })),
		updatedAt: { $serverTimestamp: true }
	};
	const coinsEarned = streakCoinsEarned(reconciled.events, STREAK_CONFIG);
	const previousLastLogin = readDate(userData.lastLoginDate);
	const shouldAdvanceLastLogin =
		latestEvent !== null &&
		(oldState.lastActiveDate === null || latestEvent.localDate >= oldState.lastActiveDate) &&
		(previousLastLogin === null || latestEvent.startedAtUtc.getTime() > previousLastLogin.getTime());
	const user: StreakMap = {
		// Legacy fields stay in place for older app versions.
		streakDays: newState.current,
		...(latestEvent && shouldAdvanceLastLogin ? { lastLoginDate: { $timestamp: latestEvent.startedAtUtc.toISOString() } } : {}),
		longestStreak: newState.longest,
		lastActiveDate: newState.lastActiveDate,
		streakFreezeInventory: newState.freezeInventory,
		streakPrevious: newState.previousStreak,
		// Lets the reminder job warn before the repair window closes.
		streakRepairDeadline: newState.repairDeadlineUtc ? { $timestamp: newState.repairDeadlineUtc.toISOString() } : { $delete: true },
		...(creditCoins && coinsEarned > 0 ? { wallet: { coins: (typeof wallet?.coins === 'number' ? wallet.coins : 0) + coinsEarned } } : {}),
		streakTimeZoneId: a.timeZoneId,
		streakUpdatedAt: { $serverTimestamp: true },
		...(latestEvent && shouldAdvanceLastLogin ? { lastStreakActivity: latestEvent.activity } : {})
	};
	return { state: newState, writes: { days, events, state, user } };
}

export { emptyStreakState };
