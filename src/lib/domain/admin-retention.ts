// Port of packages/shared_ui/lib/screens/admin/retention/retention_calculator.dart (the released app's Retention tab).
// Pure: inputs come from users/{uid}/activeDays/{yyyy-MM-dd} and the users documents (features/admin/data/retention.ts reads them).
// Days are LOCAL calendar days of the admin's device, as in Flutter.

export interface CohortUser {
	uid: string;
	createdAt: Date;
	isPremium: boolean;
}
export interface PremiumUser {
	uid: string;
	source: string | null;
	expiry: Date | null;
}
export interface RetentionRate {
	eligible: number;
	retained: number;
	rate: number | null;
}
export interface SegmentRetention {
	d1: RetentionRate;
	d7: RetentionRate;
	d30: RetentionRate;
}
export interface DailyActive {
	date: string;
	free: number;
	premium: number;
}
export interface ActiveCounts {
	total: number;
	premium: number;
	free: number;
}
export interface RetentionReport {
	trackingStart: string | null;
	all: SegmentRetention;
	free: SegmentRetention;
	premium: SegmentRetention;
	daily: DailyActive[];
	dau: ActiveCounts;
	wau: ActiveCounts;
	mau: ActiveCounts;
	funnel: { signups: number; returned: number; activeLast7Days: number; premium: number };
	premiumHealth: { total: number; bySource: Record<string, number>; expiringIn7Days: number; noExpiry: number; expiredStillFlagged: number };
	stickiness: number | null;
}

export const LOOKBACK_DAYS = 35;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
export const dayKey = (t: Date) => `${pad(t.getFullYear(), 4)}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
/** Calendar-day arithmetic that is safe across DST changes. */
export const addLocalDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const lookbackStart = (now: Date) => addLocalDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), -(LOOKBACK_DAYS - 1));
const localDay = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate());
const counts = (total: number, premium: number): ActiveCounts => ({ total, premium, free: total - premium });

export function buildRetention(a: { now: Date; activity: Map<string, Set<string>>; cohort: CohortUser[]; premiumUids: Set<string>; premiumUsers: PremiumUser[]; chartDays?: number }): RetentionReport {
	const chartDays = a.chartDays ?? 14;
	const today = localDay(a.now);
	const todayKey = dayKey(today);
	const wauStart = dayKey(addLocalDays(today, -6));
	const mauStart = dayKey(addLocalDays(today, -29));

	let trackingStart: string | null = null;
	for (const days of a.activity.values()) for (const d of days) if (trackingStart === null || d < trackingStart) trackingStart = d;

	const chartKeys: string[] = [];
	for (let i = chartDays - 1; i >= 0; i--) chartKeys.push(dayKey(addLocalDays(today, -i)));
	const free = new Map(chartKeys.map((k) => [k, 0]));
	const prem = new Map(chartKeys.map((k) => [k, 0]));
	let dau = 0, dauP = 0, wau = 0, wauP = 0, mau = 0, mauP = 0;
	for (const [uid, days] of a.activity) {
		const isPrem = a.premiumUids.has(uid);
		let inDay = false, inWeek = false, inMonth = false;
		for (const d of days) {
			if (d >= mauStart && d <= todayKey) {
				inMonth = true;
				if (d >= wauStart) inWeek = true;
				if (d === todayKey) inDay = true;
			}
			const series = isPrem ? prem : free;
			if (series.has(d)) series.set(d, series.get(d)! + 1);
		}
		const p = isPrem ? 1 : 0;
		if (inDay) {
			dau++;
			dauP += p;
		}
		if (inWeek) {
			wau++;
			wauP += p;
		}
		if (inMonth) {
			mau++;
			mauP += p;
		}
	}

	const tracked = trackingStart === null ? [] : a.cohort.filter((u) => dayKey(localDay(u.createdAt)) >= trackingStart!);
	const segment = (users: CohortUser[]): SegmentRetention => {
		const el: Record<number, number> = { 1: 0, 7: 0, 30: 0 };
		const re: Record<number, number> = { 1: 0, 7: 0, 30: 0 };
		for (const u of users) {
			const signup = localDay(u.createdAt);
			const days = a.activity.get(u.uid) ?? new Set<string>();
			for (const n of [1, 7, 30]) {
				const target = addLocalDays(signup, n);
				if (!(target < today)) continue; // a milestone counts once its day is over
				el[n]++;
				if (days.has(dayKey(target))) re[n]++;
			}
		}
		const rate = (n: number): RetentionRate => ({ eligible: el[n], retained: re[n], rate: el[n] === 0 ? null : re[n] / el[n] });
		return { d1: rate(1), d7: rate(7), d30: rate(30) };
	};

	let returned = 0, active7 = 0, premiumSignups = 0;
	for (const u of tracked) {
		const signupKey = dayKey(localDay(u.createdAt));
		const days = [...(a.activity.get(u.uid) ?? [])];
		if (days.some((d) => d > signupKey)) returned++;
		if (days.some((d) => d >= wauStart)) active7++;
		if (u.isPremium) premiumSignups++;
	}

	const bySource: Record<string, number> = {};
	let expiring = 0, noExpiry = 0, stale = 0;
	const soon = new Date(a.now.getTime() + 7 * 86_400_000);
	for (const p of a.premiumUsers) {
		const src = p.source ?? 'unknown';
		bySource[src] = (bySource[src] ?? 0) + 1;
		if (p.expiry === null) noExpiry++;
		else if (p.expiry < a.now) stale++;
		else if (p.expiry < soon) expiring++;
	}

	return {
		trackingStart,
		all: segment(tracked),
		free: segment(tracked.filter((u) => !u.isPremium)),
		premium: segment(tracked.filter((u) => u.isPremium)),
		daily: chartKeys.map((k) => ({ date: k, free: free.get(k)!, premium: prem.get(k)! })),
		dau: counts(dau, dauP),
		wau: counts(wau, wauP),
		mau: counts(mau, mauP),
		funnel: { signups: tracked.length, returned, activeLast7Days: active7, premium: premiumSignups },
		premiumHealth: { total: a.premiumUsers.length, bySource, expiringIn7Days: expiring, noExpiry, expiredStillFlagged: stale },
		stickiness: mau === 0 ? null : dau / mau
	};
}
