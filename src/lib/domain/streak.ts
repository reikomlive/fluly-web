// Port of packages/shared_ui/lib/services/streak/streak_engine.dart. Pure rules, no storage or Firebase.
// Dates are local-calendar day keys 'YYYY-MM-DD'; instants are JS Dates (UTC underneath). The default calendar follows
// the device's local zone exactly like DeviceLocalStreakCalendar; tests inject a fixed-zone calendar.

export type StreakActivity =
	| 'lessonRead'
	| 'flashcardReview'
	| 'pronunciationPractice'
	| 'speakRoom'
	| 'conversation'
	| 'writingPractice'
	| 'recordingNote'
	| 'quizAnswer';
export const STREAK_ACTIVITIES: readonly StreakActivity[] = ['lessonRead', 'flashcardReview', 'pronunciationPractice', 'speakRoom', 'conversation', 'writingPractice', 'recordingNote', 'quizAnswer'];

export type StreakDayStatus = 'practiced' | 'freeze' | 'grace' | 'repair' | 'rest' | 'missed';
const DAY_STATUSES: readonly StreakDayStatus[] = ['practiced', 'freeze', 'grace', 'repair', 'rest', 'missed'];
export type StreakStatus = 'none' | 'safeToday' | 'atRisk' | 'frozen' | 'brokenRepairable' | 'broken';
export type StreakEventType = 'extended' | 'freezeUsed' | 'graceUsed' | 'broken' | 'milestone' | 'repairStarted' | 'repairCompleted' | 'repairRejected' | 'activityRejected';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface StreakConfig {
	minimumXp: number;
	freezeCap: number;
	repairWindowMs: number;
	restDaysPerWeek: number;
	graceUnlockStreak: number;
	graceCooldownDays: number;
	maxBackdateMs: number;
	maxFutureSkewMs: number;
	weeklyTarget: number;
	repairCoinCost: number;
	coinsPerLearningDay: number;
	coinsPerMilestoneDay: number;
	comebackChallengeXp: number;
	maxRemindersPerDay: number;
	milestones: readonly number[];
}

export const STREAK_CONFIG: StreakConfig = {
	minimumXp: 10,
	freezeCap: 2,
	repairWindowMs: 48 * HOUR,
	restDaysPerWeek: 2,
	graceUnlockStreak: 30,
	graceCooldownDays: 90,
	maxBackdateMs: 48 * HOUR,
	maxFutureSkewMs: 5 * 60_000,
	weeklyTarget: 5,
	repairCoinCost: 50,
	coinsPerLearningDay: 5,
	coinsPerMilestoneDay: 2,
	comebackChallengeXp: 20,
	maxRemindersPerDay: 2,
	milestones: [3, 7, 14, 30, 50, 100, 200, 365]
};

export interface StreakCalendar {
	dateKey(instant: Date, timeZoneId: string): string;
	endOfDayUtc(localDate: string, timeZoneId: string): Date;
	/** DateTime.weekday of an instant in the calendar's zone: Monday 1 to Sunday 7. */
	weekday(instant: Date): number;
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');
export const streakDateKey = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;

export const deviceCalendar: StreakCalendar = {
	weekday: (i) => (i.getDay() === 0 ? 7 : i.getDay()),
	dateKey: (i) => streakDateKey(i.getFullYear(), i.getMonth() + 1, i.getDate()),
	endOfDayUtc(localDate) {
		const d = parseStreakDate(localDate);
		return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
	}
};

/** DateTime.utc(y, m, d) from a key; 1970-01-01 when malformed (Dart: parts != 3, int.tryParse fallbacks). */
export function parseStreakDate(value: string): Date {
	const parts = value.split('-');
	if (parts.length !== 3) return new Date(Date.UTC(1970, 0, 1));
	const n = (s: string, fallback: number) => (/^[+-]?\d+$/.test(s.trim()) ? parseInt(s, 10) : fallback);
	return new Date(Date.UTC(n(parts[0], 1970), n(parts[1], 1) - 1, n(parts[2], 1)));
}

const addDays = (date: string, days: number): string => {
	const p = new Date(parseStreakDate(date).getTime() + days * DAY);
	return streakDateKey(p.getUTCFullYear(), p.getUTCMonth() + 1, p.getUTCDate());
};
const nextDate = (d: string) => addDays(d, 1);
/** Whole days, truncated toward zero like Duration.inDays. */
const daysBetween = (from: string, to: string) => Math.trunc((parseStreakDate(to).getTime() - parseStreakDate(from).getTime()) / DAY);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Dart DateTime.weekday: Monday 1 .. Sunday 7. */
const weekdayUtc = (d: Date) => (d.getUTCDay() === 0 ? 7 : d.getUTCDay());
const weekStart = (date: string): string => {
	const p = parseStreakDate(date);
	const m = new Date(p.getTime() - (weekdayUtc(p) - 1) * DAY);
	return streakDateKey(m.getUTCFullYear(), m.getUTCMonth() + 1, m.getUTCDate());
};

// ---- records and state ----------------------------------------------------------------------------------------

export interface StreakDayRecord {
	localDate: string;
	status: StreakDayStatus;
	timeZoneId: string;
	activityIds: string[];
	createdAtUtc: Date | null;
}

export type StreakMap = Record<string, unknown>;

export function dayToMap(r: StreakDayRecord): StreakMap {
	return { localDate: r.localDate, status: r.status, timeZoneId: r.timeZoneId, activityIds: r.activityIds, ...(r.createdAtUtc ? { createdAtUtc: r.createdAtUtc.toISOString() } : {}) };
}

const asRecord = (v: unknown): StreakMap | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as StreakMap) : null);
const str = (v: unknown): string | null => (v === undefined || v === null ? null : String(v));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : null);
const parseDate = (v: unknown): Date | null => {
	const s = str(v);
	if (s === null || s === '') return null;
	const t = Date.parse(s);
	return Number.isNaN(t) ? null : new Date(t);
};

function dayFromMap(m: StreakMap): StreakDayRecord {
	const status = str(m.status);
	return {
		localDate: str(m.localDate) ?? '',
		status: (DAY_STATUSES as readonly string[]).includes(status ?? '') ? (status as StreakDayStatus) : 'practiced',
		timeZoneId: str(m.timeZoneId) ?? 'local',
		activityIds: Array.isArray(m.activityIds) ? m.activityIds.map((x) => String(x)) : [],
		createdAtUtc: parseDate(m.createdAtUtc)
	};
}

export interface StreakActivityEvent {
	id: string;
	localDate: string;
	startedAtUtc: Date;
	timeZoneId: string;
	activity: StreakActivity;
	xpEarned: number;
	completedLesson: boolean;
}

export const qualifies = (e: StreakActivityEvent, c: StreakConfig = STREAK_CONFIG) => e.completedLesson || e.xpEarned >= c.minimumXp;

export function activityToMap(e: StreakActivityEvent): StreakMap {
	return { id: e.id, localDate: e.localDate, startedAtUtc: e.startedAtUtc.toISOString(), timeZoneId: e.timeZoneId, activity: e.activity, xpEarned: e.xpEarned, completedLesson: e.completedLesson };
}

export function activityFromMap(m: StreakMap): StreakActivityEvent {
	const a = str(m.activity);
	return {
		id: str(m.id) ?? '',
		localDate: str(m.localDate) ?? '',
		startedAtUtc: parseDate(m.startedAtUtc) ?? new Date(0),
		timeZoneId: str(m.timeZoneId) ?? 'local',
		activity: (STREAK_ACTIVITIES as readonly string[]).includes(a ?? '') ? (a as StreakActivity) : 'lessonRead',
		xpEarned: num(m.xpEarned) ?? 0,
		completedLesson: m.completedLesson === true
	};
}

export interface StreakState {
	current: number;
	longest: number;
	lastActiveDate: string | null;
	freezeInventory: number;
	graceLastUsedDate: string | null;
	previousStreak: number;
	firstMissedDate: string | null;
	repairDeadlineUtc: Date | null;
	repaired: boolean;
	timeZoneId: string;
	lastTimeZoneChangeDate: string | null;
	records: Record<string, StreakDayRecord>;
	restDayDates: string[];
	claimedMilestones: number[];
}

export const emptyStreakState = (): StreakState => ({
	current: 0,
	longest: 0,
	lastActiveDate: null,
	freezeInventory: 0,
	graceLastUsedDate: null,
	previousStreak: 0,
	firstMissedDate: null,
	repairDeadlineUtc: null,
	repaired: false,
	timeZoneId: 'local',
	lastTimeZoneChangeDate: null,
	records: {},
	restDayDates: [],
	claimedMilestones: []
});

export function stateFromMap(map: StreakMap): StreakState {
	const raw = asRecord(map.records) ?? {};
	const records: Record<string, StreakDayRecord> = {};
	for (const [k, v] of Object.entries(raw)) {
		const r = asRecord(v);
		if (r) records[k] = dayFromMap(r);
	}
	return {
		current: num(map.current) ?? 0,
		longest: num(map.longest) ?? 0,
		lastActiveDate: str(map.lastActiveDate),
		freezeInventory: num(map.freezeInventory) ?? 0,
		graceLastUsedDate: str(map.graceLastUsedDate),
		previousStreak: num(map.previousStreak) ?? 0,
		firstMissedDate: str(map.firstMissedDate),
		repairDeadlineUtc: parseDate(map.repairDeadlineUtc),
		repaired: map.repaired === true,
		timeZoneId: str(map.timeZoneId) ?? 'local',
		lastTimeZoneChangeDate: str(map.lastTimeZoneChangeDate),
		records,
		restDayDates: [...new Set(Array.isArray(map.restDayDates) ? map.restDayDates.map((x) => String(x)) : [])],
		claimedMilestones: [...new Set(Array.isArray(map.claimedMilestones) ? map.claimedMilestones.filter((x): x is number => typeof x === 'number').map((x) => Math.trunc(x)) : [])]
	};
}

/** StreakState.fromLegacy: the old counter is a safe floor. */
export function stateFromLegacy(a: { storedStreak: number; lastActive: Date | null; longest?: number; timeZoneId?: string; calendar?: StreakCalendar }): StreakState {
	const cal = a.calendar ?? deviceCalendar;
	const tz = a.timeZoneId ?? 'local';
	const activeDate = a.lastActive ? cal.dateKey(a.lastActive, tz) : null;
	const current = Math.min(1_000_000, Math.max(0, a.storedStreak));
	const longest = a.longest ?? 0;
	return {
		...emptyStreakState(),
		current,
		longest: longest > a.storedStreak ? longest : a.storedStreak,
		lastActiveDate: activeDate,
		timeZoneId: tz,
		records: activeDate ? { [activeDate]: { localDate: activeDate, status: 'practiced', timeZoneId: tz, activityIds: [], createdAtUtc: null } } : {}
	};
}

export function stateToMap(s: StreakState): StreakMap {
	const records: StreakMap = {};
	for (const [k, v] of Object.entries(s.records)) records[k] = dayToMap(v);
	return {
		current: s.current,
		longest: s.longest,
		lastActiveDate: s.lastActiveDate,
		freezeInventory: s.freezeInventory,
		graceLastUsedDate: s.graceLastUsedDate,
		previousStreak: s.previousStreak,
		firstMissedDate: s.firstMissedDate,
		repairDeadlineUtc: s.repairDeadlineUtc ? s.repairDeadlineUtc.toISOString() : null,
		repaired: s.repaired,
		timeZoneId: s.timeZoneId,
		lastTimeZoneChangeDate: s.lastTimeZoneChangeDate,
		records,
		restDayDates: [...s.restDayDates].sort(),
		claimedMilestones: [...s.claimedMilestones].sort((a, b) => a - b)
	};
}

export interface StreakEvent {
	type: StreakEventType;
	localDate: string;
	value?: number;
}
export interface StreakReconcileResult {
	state: StreakState;
	events: StreakEvent[];
}

export function streakCoinsEarned(events: Iterable<StreakEvent>, c: StreakConfig = STREAK_CONFIG): number {
	let coins = 0;
	for (const e of events) {
		if (e.type === 'extended') coins += c.coinsPerLearningDay;
		else if (e.type === 'milestone') coins += (e.value ?? 0) * c.coinsPerMilestoneDay;
	}
	return coins;
}

// ---- gap bridging ---------------------------------------------------------------------------------------------

interface GapDecision {
	hasGap: boolean;
	proposed: Record<string, StreakDayRecord>;
	freezeInventory: number;
	graceLastUsedDate: string | null;
	uncoveredDate: string | null;
}

const graceAvailable = (last: string | null, target: string, c: StreakConfig) => last === null || daysBetween(last, target) >= c.graceCooldownDays;
const rec = (localDate: string, status: StreakDayStatus, timeZoneId: string): StreakDayRecord => ({ localDate, status, timeZoneId, activityIds: [], createdAtUtc: null });

function bridgeGap(a: {
	lastActiveDate: string;
	endExclusiveDate: string;
	current: number;
	freezeInventory: number;
	graceLastUsedDate: string | null;
	records: Record<string, StreakDayRecord>;
	restDayDates: Set<string>;
	timeZoneId: string;
	config: StreakConfig;
}): GapDecision {
	const gapDays = daysBetween(a.lastActiveDate, a.endExclusiveDate) - 1;
	if (gapDays <= 0) return { hasGap: false, proposed: {}, freezeInventory: a.freezeInventory, graceLastUsedDate: a.graceLastUsedDate, uncoveredDate: null };
	const proposed: Record<string, StreakDayRecord> = {};
	let freezes = a.freezeInventory;
	let lastGrace = a.graceLastUsedDate;
	let graceConsumed = false;
	let uncovered: string | null = null;
	if (gapDays > 31) uncovered = nextDate(a.lastActiveDate);
	else {
		for (let offset = 1; offset <= gapDays; offset++) {
			const date = addDays(a.lastActiveDate, offset);
			const existing = a.records[date];
			const s = existing?.status;
			if (s === 'practiced' || s === 'rest' || s === 'freeze' || s === 'grace' || s === 'repair') continue;
			if (s === 'missed') {
				uncovered = date;
				break;
			}
			if (a.restDayDates.has(date)) {
				proposed[date] = rec(date, 'rest', a.timeZoneId);
				continue;
			}
			if (a.current >= a.config.graceUnlockStreak && !graceConsumed && graceAvailable(lastGrace, date, a.config)) {
				lastGrace = date;
				graceConsumed = true;
				proposed[date] = rec(date, 'grace', a.timeZoneId);
				continue;
			}
			if (freezes > 0) {
				freezes--;
				proposed[date] = rec(date, 'freeze', a.timeZoneId);
				continue;
			}
			uncovered = date;
			break;
		}
	}
	return { hasGap: true, proposed, freezeInventory: freezes, graceLastUsedDate: graceConsumed ? lastGrace : a.graceLastUsedDate, uncoveredDate: uncovered };
}

function resolveTimeZoneId(state: StreakState, requested: string, now: Date, cal: StreakCalendar): string {
	if (state.timeZoneId === 'local' || state.timeZoneId === requested) return requested;
	const currentLocalDate = cal.dateKey(now, state.timeZoneId);
	if (state.lastTimeZoneChangeDate === currentLocalDate) return state.timeZoneId;
	return requested;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// ---- engine ---------------------------------------------------------------------------------------------------

export function reconcile(a: { state: StreakState; activities: Iterable<StreakActivityEvent>; now: Date; timeZoneId: string; config?: StreakConfig; calendar?: StreakCalendar }): StreakReconcileResult {
	const config = a.config ?? STREAK_CONFIG;
	const cal = a.calendar ?? deviceCalendar;
	const state = a.state;
	let current = state.current;
	let longest = state.longest > state.current ? state.longest : state.current;
	let lastActiveDate = state.lastActiveDate;
	let freezes = clamp(state.freezeInventory, 0, config.freezeCap);
	let graceLastUsedDate = state.graceLastUsedDate;
	let previousStreak = state.previousStreak;
	let firstMissedDate = state.firstMissedDate;
	let repairDeadlineUtc = state.repairDeadlineUtc;
	let repaired = state.repaired;
	const records: Record<string, StreakDayRecord> = { ...state.records };
	const restDayDates = new Set(state.restDayDates);
	const claimed = new Set(state.claimedMilestones);
	const events: StreakEvent[] = [];
	const receipt = new Date(a.now.getTime());
	const timeZoneId = resolveTimeZoneId(state, a.timeZoneId, a.now, cal);
	let lastTimeZoneChangeDate = state.lastTimeZoneChangeDate;
	if (state.timeZoneId !== timeZoneId) lastTimeZoneChangeDate = cal.dateKey(a.now, timeZoneId);
	const today = cal.dateKey(a.now, timeZoneId);

	const ordered = [...a.activities].sort((x, y) => cmp(x.localDate, y.localDate) || x.startedAtUtc.getTime() - y.startedAtUtc.getTime());

	for (const activity of ordered) {
		const age = receipt.getTime() - activity.startedAtUtc.getTime();
		const dateAge = daysBetween(activity.localDate, today);
		const validTimestamp = age >= -config.maxFutureSkewMs && age <= config.maxBackdateMs;
		// A stored local day can be one date ahead after crossing the date line; the bounded timestamp still prevents backdating.
		const validDate = dateAge >= -1 && activity.localDate !== '' && dateAge <= Math.trunc(config.maxBackdateMs / DAY) + 1;
		if (!validTimestamp || !validDate || !qualifies(activity, config)) {
			events.push({ type: 'activityRejected', localDate: activity.localDate });
			continue;
		}

		const existing = records[activity.localDate];
		if (existing?.status === 'practiced') {
			records[activity.localDate] = { ...existing, activityIds: [...new Set([...existing.activityIds, activity.id])].sort() };
			continue;
		}

		// Late syncs fill the calendar without moving the active edge backward.
		if (lastActiveDate !== null && cmp(activity.localDate, lastActiveDate) <= 0) {
			records[activity.localDate] = { localDate: activity.localDate, status: 'practiced', timeZoneId: activity.timeZoneId, activityIds: [activity.id], createdAtUtc: receipt };
			continue;
		}

		let broke = false;
		if (lastActiveDate !== null && cmp(activity.localDate, lastActiveDate) > 0) {
			const gap = bridgeGap({ lastActiveDate, endExclusiveDate: activity.localDate, current, freezeInventory: freezes, graceLastUsedDate, records, restDayDates, timeZoneId, config });
			if (gap.hasGap && gap.uncoveredDate === null) {
				Object.assign(records, gap.proposed);
				freezes = gap.freezeInventory;
				graceLastUsedDate = gap.graceLastUsedDate;
				for (const [k, v] of Object.entries(gap.proposed)) {
					if (v.status === 'freeze') events.push({ type: 'freezeUsed', localDate: k });
					else if (v.status === 'grace') events.push({ type: 'graceUsed', localDate: k });
				}
			} else if (gap.uncoveredDate !== null) {
				// Protection is all-or-nothing across the gap.
				broke = true;
				const alreadyBroken = current === 0 && previousStreak > 0 && firstMissedDate !== null;
				if (!alreadyBroken) {
					const priorRepairAvailable = previousStreak > 0 && repairDeadlineUtc !== null && !(receipt.getTime() > repairDeadlineUtc.getTime());
					if (priorRepairAvailable) {
						if (current > previousStreak) previousStreak = current;
						records[gap.uncoveredDate] = rec(gap.uncoveredDate, 'missed', timeZoneId);
					} else {
						previousStreak = current;
						firstMissedDate = gap.uncoveredDate;
						repairDeadlineUtc = new Date(cal.endOfDayUtc(gap.uncoveredDate, timeZoneId).getTime() + config.repairWindowMs);
						records[gap.uncoveredDate] = rec(gap.uncoveredDate, 'missed', timeZoneId);
					}
					repaired = false;
					events.push({ type: 'broken', localDate: gap.uncoveredDate, value: previousStreak });
				}
				current = 0;
			}
		}

		const oldCurrent = current;
		current = broke ? 1 : current === 0 ? 1 : current + 1;
		longest = current > longest ? current : longest;
		lastActiveDate = activity.localDate;
		records[activity.localDate] = {
			localDate: activity.localDate,
			status: 'practiced',
			timeZoneId: activity.timeZoneId,
			activityIds: [...new Set([...(existing?.activityIds ?? []), activity.id])].sort(),
			createdAtUtc: existing?.createdAtUtc ?? receipt
		};
		if (current > oldCurrent && !broke) events.push({ type: 'extended', localDate: activity.localDate, value: current });

		for (const milestone of config.milestones) {
			if (oldCurrent < milestone && current >= milestone && !claimed.has(milestone)) {
				claimed.add(milestone);
				freezes = clamp(freezes + 1, 0, config.freezeCap);
				events.push({ type: 'milestone', localDate: activity.localDate, value: milestone });
			}
		}

		// A fresh run starts a new repair opportunity only after any old one expires.
		if (repaired) {
			previousStreak = 0;
			firstMissedDate = null;
			repairDeadlineUtc = null;
			repaired = false;
		}
	}

	// Evaluate fully ended days lazily on reads as well; today is not missed until its local day ends.
	if (current > 0 && lastActiveDate !== null && cmp(lastActiveDate, today) < 0) {
		const gap = bridgeGap({ lastActiveDate, endExclusiveDate: today, current, freezeInventory: freezes, graceLastUsedDate, records, restDayDates, timeZoneId, config });
		if (gap.hasGap && gap.uncoveredDate === null) {
			Object.assign(records, gap.proposed);
			freezes = gap.freezeInventory;
			graceLastUsedDate = gap.graceLastUsedDate;
			for (const [k, v] of Object.entries(gap.proposed)) {
				if (v.status === 'freeze') events.push({ type: 'freezeUsed', localDate: k });
				else if (v.status === 'grace') events.push({ type: 'graceUsed', localDate: k });
			}
		} else if (gap.uncoveredDate !== null) {
			const priorRepairAvailable = previousStreak > 0 && repairDeadlineUtc !== null && !(receipt.getTime() > repairDeadlineUtc.getTime());
			if (priorRepairAvailable) {
				if (current > previousStreak) previousStreak = current;
			} else {
				previousStreak = current;
				firstMissedDate = gap.uncoveredDate;
				repairDeadlineUtc = new Date(cal.endOfDayUtc(gap.uncoveredDate, timeZoneId).getTime() + config.repairWindowMs);
			}
			current = 0;
			repaired = false;
			records[gap.uncoveredDate] = rec(gap.uncoveredDate, 'missed', timeZoneId);
			events.push({ type: 'broken', localDate: gap.uncoveredDate, value: previousStreak });
		}
	}

	for (const d of [...restDayDates]) if (cmp(d, today) < 0) restDayDates.delete(d);
	// Prune only old cache entries; Firestore keeps the per-day ledger.
	const cutoff = addDays(today, -366);
	for (const d of Object.keys(records)) if (cmp(d, cutoff) < 0) delete records[d];

	return {
		state: { current, longest, lastActiveDate, freezeInventory: freezes, graceLastUsedDate, previousStreak, firstMissedDate, repairDeadlineUtc, repaired, timeZoneId, lastTimeZoneChangeDate, records, restDayDates: [...restDayDates], claimedMilestones: [...claimed] },
		events
	};
}

// ---- rest days and repair (StreakEngine.planRestDay / repair) ---------------------------------------------------

/** Dart: `identical(result.state, state)` means "rejected"; the same object is returned here. */
export function planRestDay(a: { state: StreakState; localDate: string; today: string; timeZoneId: string; config?: StreakConfig }): StreakReconcileResult {
	const config = a.config ?? STREAK_CONFIG;
	const state = a.state;
	const same = { state, events: [] as StreakEvent[] };
	if (cmp(a.localDate, a.today) <= 0) return same;
	if (state.records[a.localDate]?.status === 'practiced') return same;
	const start = weekStart(a.localDate);
	const end = addDays(start, 7);
	const reservedInWeek = state.restDayDates.filter((d) => cmp(d, start) >= 0 && cmp(d, end) < 0).length;
	if (!state.restDayDates.includes(a.localDate) && reservedInWeek >= config.restDaysPerWeek) return same;
	const restDates = [...new Set([...state.restDayDates, a.localDate])];
	return {
		state: {
			...state,
			timeZoneId: a.timeZoneId,
			records: { ...state.records, [a.localDate]: { localDate: a.localDate, status: 'rest', timeZoneId: a.timeZoneId, activityIds: [], createdAtUtc: null } },
			restDayDates: restDates
		},
		events: []
	};
}

export function repair(a: { state: StreakState; now: Date; timeZoneId: string; paymentConfirmed: boolean; comebackChallengeCompleted: boolean }): StreakReconcileResult {
	const state = a.state;
	const date = state.firstMissedDate;
	const deadline = state.repairDeadlineUtc;
	if (date === null || deadline === null || state.previousStreak <= 0 || state.repaired || a.now.getTime() > deadline.getTime() || (!a.paymentConfirmed && !a.comebackChallengeCompleted)) {
		return { state, events: [{ type: 'repairRejected', localDate: date ?? '' }] };
	}
	const records: Record<string, StreakDayRecord> = { ...state.records, [date]: { localDate: date, status: 'repair', timeZoneId: a.timeZoneId, activityIds: [], createdAtUtc: new Date(a.now.getTime()) } };
	const restoredCurrent = state.current > 0 ? state.previousStreak + 1 + state.current : state.previousStreak + 1;
	return {
		state: {
			...state,
			current: restoredCurrent,
			longest: restoredCurrent > state.longest ? restoredCurrent : state.longest,
			lastActiveDate: state.lastActiveDate ?? date,
			previousStreak: 0,
			firstMissedDate: date,
			repairDeadlineUtc: deadline,
			repaired: true,
			timeZoneId: a.timeZoneId,
			records
		},
		events: [
			{ type: 'repairStarted', localDate: date },
			{ type: 'repairCompleted', localDate: date }
		]
	};
}

// ---- summary --------------------------------------------------------------------------------------------------

export interface StreakWeekDay {
	localDate: string;
	status: StreakDayStatus | null;
}
export interface StreakSummary {
	status: StreakStatus;
	current: number;
	longest: number;
	freezes: number;
	repairDeadline: Date | null;
	secondsUntilDayEnds: number;
	nextMilestone: number | null;
	week: StreakWeekDay[];
	calendarWeek: StreakWeekDay[];
	weekPracticed: number;
	calendarWeekPracticed: number;
	weeklyTarget: number;
	previousStreak: number;
}

export function summarize(a: { state: StreakState; now: Date; timeZoneId: string; config?: StreakConfig; calendar?: StreakCalendar }): StreakSummary {
	const config = a.config ?? STREAK_CONFIG;
	const cal = a.calendar ?? deviceCalendar;
	const state = a.state;
	const timeZoneId = resolveTimeZoneId(state, a.timeZoneId, a.now, cal);
	const today = cal.dateKey(a.now, timeZoneId);
	const todayRecord = state.records[today];
	const deadline = state.repairDeadlineUtc;
	const yesterday = addDays(today, -1);
	const ys = state.records[yesterday]?.status;
	const protectedYesterday = state.lastActiveDate !== null && cmp(state.lastActiveDate, yesterday) < 0 && (ys === 'freeze' || ys === 'grace');
	const repairable = state.previousStreak > 0 && !state.repaired && deadline !== null && !(a.now.getTime() > deadline.getTime());
	let status: StreakStatus;
	const ts = todayRecord?.status;
	if (ts === 'practiced' || ts === 'repair' || ts === 'rest') status = 'safeToday';
	else if (ts === 'freeze') status = 'frozen';
	else if (protectedYesterday) status = 'frozen';
	else if (repairable && state.current > 0) status = 'brokenRepairable';
	else if (state.current > 0) status = 'atRisk';
	else if (repairable) status = 'brokenRepairable';
	else if (state.previousStreak > 0) status = 'broken';
	else status = 'none';

	const week: StreakWeekDay[] = [];
	let practiced = 0;
	for (let offset = -6; offset <= 0; offset++) {
		const date = addDays(today, offset);
		const r = state.records[date];
		week.push({ localDate: date, status: r?.status ?? null });
		if (r?.status === 'practiced') practiced++;
	}
	const calendarWeek: StreakWeekDay[] = [];
	let calendarWeekPracticed = 0;
	// Dart reads the weekday from `now` in the device zone.
	const nowWeekday = cal.weekday(a.now);
	const mondayOffset = -(nowWeekday - 1);
	for (let i = 0; i < 7; i++) {
		const date = addDays(today, mondayOffset + i);
		const r = state.records[date];
		calendarWeek.push({ localDate: date, status: r?.status ?? null });
		if (r?.status === 'practiced') calendarWeekPracticed++;
	}
	let nextMilestone: number | null = null;
	for (const m of config.milestones) if (m > state.current && (nextMilestone === null || m < nextMilestone)) nextMilestone = m;
	const seconds = Math.trunc((cal.endOfDayUtc(today, timeZoneId).getTime() - a.now.getTime()) / 1000);
	return {
		status,
		current: state.current,
		longest: state.longest,
		freezes: state.freezeInventory,
		repairDeadline: repairable ? deadline : null,
		secondsUntilDayEnds: seconds < 0 ? 0 : seconds,
		nextMilestone,
		week,
		calendarWeek,
		weekPracticed: practiced,
		calendarWeekPracticed,
		weeklyTarget: config.weeklyTarget,
		previousStreak: state.previousStreak
	};
}

export function summaryToMap(s: StreakSummary): StreakMap {
	return {
		status: s.status,
		current: s.current,
		longest: s.longest,
		freezes: s.freezes,
		repairDeadline: s.repairDeadline ? s.repairDeadline.toISOString() : null,
		secondsUntilDayEnds: s.secondsUntilDayEnds,
		nextMilestone: s.nextMilestone,
		week: s.week.map((d) => ({ date: d.localDate, status: d.status })),
		weekPracticed: s.weekPracticed,
		weeklyTarget: s.weeklyTarget,
		previousStreak: s.previousStreak
	};
}
