// Port of StreakTracker (packages/shared_ui/lib/services/streak/streak_tracker.dart): record(), summary(), the pending queue and the
// local cache, under the same SharedPreferences keys, plus repairWithCoins and planRestDay. The daily reminder banner is ported (dailyReminder). Not ported on purpose: the home screen widget (StreakWidgetService, an Android/iOS widget) and the review prompt (ReviewPrompt asks the store for an app review and returns at once on kIsWeb), see ARCHITECTURE.md.
import { planRestDay, activityToMap, activityFromMap, deviceCalendar, emptyStreakState, qualifies, reconcile, stateFromLegacy, stateFromMap, stateToMap, summarize, type StreakActivity, type StreakActivityEvent, type StreakCalendar, type StreakState, type StreakSummary, type StreakMap } from '$lib/domain/streak';
import { planStreakSync } from '$lib/domain/streak-sync';
import { planRepair, planRestDayWrite, type RepairResult } from '$lib/domain/streak-repair';
import type { Backend } from '$lib/firebase/backend';
import { newRequestId, type WalletApi } from '$lib/features/wallet/wallet-client';
import type { PrefsStore } from '$lib/storage/prefs';
import { STREAK_OWNER_KEY } from '$lib/domain/guest';

export interface StreakUser {
	uid: string;
	/** users/{uid}.streakDays and lastLoginDate as last read (Dart: the auth user): the migration floor when nothing is stored yet. */
	streakDays: number;
	lastLoginDate: Date | null;
}

export interface StreakResult {
	streakIncremented: boolean;
	newStreak: number;
	firstActivityToday: boolean;
}

export interface TrackerDeps {
	prefs: PrefsStore;
	backend: () => Promise<Backend>;
	now?: () => Date;
	timeZoneId?: () => string;
	calendar?: StreakCalendar;
	/** Called after a recorded (non-lesson) activity, for analytics. */
	onRecorded?: (activity: StreakActivity, firstActivityToday: boolean) => void;
	/**
	 * The Supabase `wallet` function (PUBLIC_WALLET_FUNCTION). When set, the client never writes users/{uid}.wallet: the repair runs on
	 * the server, and the sync leaves the streak coins to the server (streak_claim after each sync). When null, Flutter's client writes.
	 */
	wallet?: WalletApi | null;
	/** The balance the server reported after a claim (to refresh the shown coins). */
	onCoins?: (coins: number) => void;
	/** Request ids for repairs (tests). */
	requestId?: () => string;
}

/** Dart sends DateTime.now().timeZoneName (an abbreviation); the web has the IANA id, which is what the field is meant to hold. */
export const deviceTimeZoneId = (): string => {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
	} catch {
		return 'local';
	}
};

/** `StreakConfig.maxRemindersPerDay`. */
export const MAX_REMINDERS_PER_DAY = 2;

export interface DailyReminder {
	/** The streak shown in the message (0: "ready for a short practice"). */
	streakDays: number;
	/** Records the `streak_reminder_opened` event (the person pressed Practice Now). */
	opened: () => void;
}

export const stateKey = (uid: string) => `streak_state_v2_${uid}`;
export const pendingKey = (uid: string) => `streak_pending_v2_${uid}`;

export class StreakTracker {
	private cachedUid: string | null = null;
	private cachedState: StreakState | null = null;
	private tail: Promise<void> = Promise.resolve();
	/** Resolves when the background sync of the last record() has finished (tests). */
	lastSync: Promise<void> = Promise.resolve();

	constructor(private d: TrackerDeps) {}

	private now = () => (this.d.now ? this.d.now() : new Date());
	private zone = () => (this.d.timeZoneId ? this.d.timeZoneId() : deviceTimeZoneId());
	private cal = () => this.d.calendar ?? deviceCalendar;

	get cachedStreak(): number {
		return this.cachedState?.current ?? 0;
	}

	async record(user: StreakUser, activity: StreakActivity, o: { sessionStartedAt?: Date; sessionTimeZoneId?: string; xpEarned?: number; completedLesson?: boolean } = {}): Promise<StreakResult> {
		const now = this.now();
		const zoneId = o.sessionTimeZoneId ?? this.zone();
		const startedAt = o.sessionStartedAt ?? now;
		const cal = this.cal();
		const localDate = cal.dateKey(startedAt, zoneId);
		const event: StreakActivityEvent = {
			id: `${startedAt.getTime() * 1000}_${activity}`,
			localDate,
			startedAtUtc: startedAt,
			timeZoneId: zoneId,
			activity,
			xpEarned: o.xpEarned ?? 0,
			completedLesson: o.completedLesson ?? false
		};
		const previous = this.loadState(user, zoneId);
		if (!qualifies(event)) return { streakIncremented: false, newStreak: previous.current, firstActivityToday: false };
		const today = cal.dateKey(now, zoneId);
		const firstActivityToday = localDate === today && previous.records[today]?.status !== 'practiced';

		// Persist the queued event before attempting Firestore, so an offline completion survives for the next sync.
		const pending = await this.appendPending(user.uid, event);
		const local = reconcile({ state: previous, activities: [event], now, timeZoneId: zoneId, calendar: cal });
		this.saveLocal(user.uid, local.state);
		if (!event.completedLesson) this.d.onRecorded?.(activity, firstActivityToday);
		this.lastSync = this.syncAfterRecord(user, zoneId, now, pending);
		const incremented = local.state.current > previous.current || local.events.some((e) => e.type === 'broken');
		return { streakIncremented: incremented, newStreak: local.state.current, firstActivityToday };
	}

	/** `hasActivityToday`: the profile's last login is today, or the local state has today as practiced. */
	hasActivityToday(user: StreakUser): boolean {
		const zoneId = this.zone();
		const cal = this.cal();
		const today = cal.dateKey(this.now(), zoneId);
		if (user.lastLoginDate && cal.dateKey(user.lastLoginDate, zoneId) === today) return true;
		return this.loadState(user, zoneId).records[today]?.status === 'practiced';
	}

	/**
	 * `StreakTracker.showDailyReminder`: null when there is nothing to show (activity today, or {@link MAX_REMINDERS_PER_DAY} shown today).
	 * Otherwise counts the reminder (`streak_reminder_date_{uid}`, `streak_reminder_count_{uid}`), logs `streak_reminder_sent` and returns what to show.
	 */
	dailyReminder(user: StreakUser): DailyReminder | null {
		if (this.hasActivityToday(user)) return null;
		const zoneId = this.zone();
		const today = this.cal().dateKey(this.now(), zoneId);
		const dateKey = `streak_reminder_date_${user.uid}`;
		const countKey = `streak_reminder_count_${user.uid}`;
		let count: number;
		try {
			count = this.d.prefs.getString(dateKey) === today ? (this.d.prefs.getInt(countKey) ?? 0) : 0;
			if (count >= MAX_REMINDERS_PER_DAY) return null;
			this.d.prefs.setString(dateKey, today);
			this.d.prefs.setInt(countKey, count + 1);
		} catch {
			return null;
		}
		const log = (action: 'sent' | 'opened') =>
			void this.d
				.backend()
				.then((b) => b.logStreakReminderEvent(user.uid, `reminder_${action}_${today}_${count + 1}`, { eventType: `streak_reminder_${action}`, localDate: today, ordinal: count + 1, timeZoneId: zoneId }))
				.catch(() => undefined);
		log('sent');
		return { streakDays: this.cachedStreak, opened: () => log('opened') };
	}

	async summary(user: StreakUser): Promise<StreakSummary> {
		const zoneId = this.zone();
		const cal = this.cal();
		let state = this.loadState(user, zoneId);
		try {
			const pending = await this.withLock(() => this.readPending(user.uid));
			state = await this.syncPending(user, zoneId, this.now(), pending);
			await this.removePending(user.uid, pending);
			this.saveLocal(user.uid, state);
			void this.claimCoins();
		} catch {
			// Sync unavailable: reconcile what is stored locally (Dart: "using local summary while sync is unavailable").
			state = reconcile({ state, activities: [], now: this.now(), timeZoneId: zoneId, calendar: cal }).state;
			this.saveLocal(user.uid, state);
		}
		return summarize({ state, now: this.now(), timeZoneId: zoneId, calendar: cal });
	}

	/**
	 * StreakTracker.planRestDay: reserves a future day (at most restDaysPerWeek per week). Local pre-check first, then the same
	 * transaction as Flutter (the rules are checked again against the stored state). False when the day is refused or the write fails.
	 */
	async planRestDay(user: StreakUser, futureDate: Date): Promise<boolean> {
		const zoneId = this.zone();
		const cal = this.cal();
		const now = this.now();
		const localDate = cal.dateKey(futureDate, zoneId);
		const today = cal.dateKey(now, zoneId);
		const state = this.loadState(user, zoneId);
		if (planRestDay({ state, localDate, today, timeZoneId: zoneId }).state === state) return false;
		try {
			const backend = await this.d.backend();
			const saved = await backend.runStreakAction(user.uid, (stateDoc, userDoc) =>
				planRestDayWrite({ stateDoc, userDoc, localDate, today, timeZoneId: zoneId, fallbackUserStreak: user.streakDays, fallbackLastLogin: user.lastLoginDate, calendar: cal })
			);
			if (!saved) return false;
			this.saveLocal(user.uid, saved);
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * StreakTracker.repairWithCoins: restores a recent break in one transaction (coin debit, repair day, repair record, events, legacy fields).
	 * Null when the repair window ended, there are too few coins or the write failed.
	 */
	async repairWithCoins(user: StreakUser): Promise<RepairResult | null> {
		if (this.d.wallet) return this.repairOnServer(user, this.d.wallet);
		const zoneId = this.zone();
		const now = this.now();
		const fallback = this.loadState(user, zoneId);
		let outcome: RepairResult | null;
		try {
			const backend = await this.d.backend();
			outcome = await backend.runStreakAction(user.uid, (stateDoc, userDoc) => planRepair({ stateDoc, userDoc, fallback, now, timeZoneId: zoneId }));
		} catch {
			return null;
		}
		if (!outcome) return null;
		this.saveLocal(user.uid, outcome.state);
		return outcome;
	}

	/** The same repair, decided and written by the wallet function in one transaction (cost, Premium and the window are checked there). */
	private async repairOnServer(user: StreakUser, wallet: WalletApi): Promise<RepairResult | null> {
		const requestId = (this.d.requestId ?? newRequestId)();
		const input = { requestId, timeZoneId: this.zone() };
		let r = await wallet.repairStreak(input);
		// The answer may have been lost after the server committed: the same id returns the stored result and never charges twice.
		if (!r.ok && (r.code === 'network' || r.code === 'temporary')) r = await wallet.repairStreak(input);
		if (!r.ok || !r.state) return null;
		this.saveLocal(user.uid, r.state);
		return { state: r.state, cost: r.cost ?? 0, coinsLeft: r.coins ?? 0, isPremium: r.isPremium === true };
	}

	/** Best effort: the server pays what the synced events earned. A failure is caught up by the next claim (events stay claimable for two days). */
	private async claimCoins(): Promise<void> {
		const wallet = this.d.wallet;
		if (!wallet) return;
		const r = await wallet.claimStreakCoins();
		if (r && r.credited > 0) this.d.onCoins?.(r.coins);
	}

	private loadState(user: StreakUser, zoneId: string): StreakState {
		if (this.cachedUid === user.uid && this.cachedState) return this.cachedState;
		try {
			const raw = this.d.prefs.getString(stateKey(user.uid));
			if (raw !== null) {
				const decoded: unknown = JSON.parse(raw);
				if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
					const restored = stateFromMap(decoded as StreakMap);
					this.cachedUid = user.uid;
					this.cachedState = restored;
					return restored;
				}
			}
		} catch {
			// use the legacy fields as the migration floor
		}
		const legacy = stateFromLegacy({ storedStreak: user.streakDays, lastActive: user.lastLoginDate, timeZoneId: zoneId, calendar: this.cal() });
		this.cachedUid = user.uid;
		this.cachedState = legacy;
		return legacy;
	}

	private saveLocal(uid: string, state: StreakState): void {
		this.cachedUid = uid;
		this.cachedState = state;
		try {
			const encoded = JSON.stringify(stateToMap(state));
			this.d.prefs.setString(stateKey(uid), encoded);
			this.d.prefs.setString('streak_state_cache', encoded);
			this.d.prefs.setInt('streak_days', state.current);
			this.d.prefs.setString(STREAK_OWNER_KEY, uid); // so a guest after sign-out does not read it (guestStreakDays)
			if (state.lastActiveDate !== null) this.d.prefs.setString('streak_last_login', state.lastActiveDate);
		} catch {
			// keep the in-memory state when local storage is unavailable
		}
	}

	private async syncAfterRecord(user: StreakUser, zoneId: string, now: Date, pending: StreakActivityEvent[]): Promise<void> {
		try {
			const remote = await this.syncPending(user, zoneId, now, pending);
			await this.removePending(user.uid, pending);
			this.saveLocal(user.uid, remote);
			await this.claimCoins();
		} catch {
			// stays queued for the next sync (Dart: "Firestore sync queued for retry")
		}
	}

	private async syncPending(user: StreakUser, zoneId: string, now: Date, pending: StreakActivityEvent[]): Promise<StreakState> {
		const backend = await this.d.backend();
		return backend.runStreakTransaction(user.uid, (stateDoc, userDoc) =>
			planStreakSync({ stateDoc, userDoc, pending, now, timeZoneId: zoneId, fallbackUserStreak: user.streakDays, fallbackLastLogin: user.lastLoginDate, calendar: this.cal(), creditCoins: !this.d.wallet })
		);
	}

	private withLock<T>(action: () => T | Promise<T>): Promise<T> {
		const previous = this.tail;
		let release!: () => void;
		this.tail = new Promise<void>((r) => (release = r));
		return previous.then(async () => {
			try {
				return await action();
			} finally {
				release();
			}
		});
	}

	private readPending(uid: string): StreakActivityEvent[] {
		try {
			return (this.d.prefs.getStringList(pendingKey(uid)) ?? []).map((s) => activityFromMap(JSON.parse(s) as StreakMap));
		} catch {
			return [];
		}
	}

	private writePending(uid: string, events: StreakActivityEvent[]): void {
		try {
			this.d.prefs.setStringList(pendingKey(uid), events.map((e) => JSON.stringify(activityToMap(e))));
		} catch {
			// Firestore remains the shared ledger when local storage is unavailable
		}
	}

	private appendPending(uid: string, event: StreakActivityEvent): Promise<StreakActivityEvent[]> {
		return this.withLock(() => {
			const events = this.readPending(uid);
			if (!events.some((e) => e.id === event.id)) {
				events.push(event);
				this.writePending(uid, events);
			}
			return events;
		});
	}

	private removePending(uid: string, synced: StreakActivityEvent[]): Promise<void> {
		return this.withLock(() => {
			if (synced.length === 0) return;
			const ids = new Set(synced.map((e) => e.id));
			this.writePending(uid, this.readPending(uid).filter((e) => !ids.has(e.id)));
		});
	}
}

export { emptyStreakState };
