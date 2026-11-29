// The released app's Analytics and Retention tabs (legacy_analytics_tab.dart and retention_tab.dart), which compute everything on the client
// from documents that exist today. The web shows them while the analytics backend is not deployed (analyticsDashboard/current missing),
// with the same queries, caps and field names. This file is the only place in the web that knows those sources.
import type { Backend } from '$lib/firebase/backend';
import { buildRetention, dayKey, lookbackStart, type CohortUser, type PremiumUser, type RetentionReport } from '$lib/domain/admin-retention';

type Store = Pick<Backend, 'adminQuery' | 'adminCount'>;
const ts = (d: Date) => ({ $timestamp: d.toISOString() });
const toDate = (v: unknown): Date | null => {
	if (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number') return new Date((v as { seconds: number }).seconds * 1000);
	if (typeof v === 'string') {
		const d = new Date(v);
		return Number.isNaN(d.getTime()) ? null : d;
	}
	return null;
};

export interface LegacyOverview {
	total: number;
	premium: number;
	active: number;
	/** Dollars: the sum of `amount_paid` (cents) of the claimed promo codes. */
	revenue: number;
	/** New users per day for the last 7 days, oldest first (index 6 = today), by whole 24 hour periods as Flutter counts them. */
	newUsers: number[];
}

/** LegacyAnalyticsTab._fetchRealStats */
export async function loadLegacyOverview(store: Store, now = new Date()): Promise<LegacyOverview> {
	const [total, premium, active, claimed, recent] = await Promise.all([
		store.adminCount({ path: 'users' }),
		store.adminCount({ path: 'users', where: [['isPremium', '==', true]] }),
		store.adminCount({ path: 'users', where: [['lastActiveAt', '>', ts(new Date(now.getTime() - 86_400_000))]] }),
		store.adminQuery({ path: 'promo_codes', where: [['isClaimed', '==', true]] }),
		store.adminQuery({ path: 'users', where: [['createdAt', '>', ts(new Date(now.getTime() - 7 * 86_400_000))]] })
	]);
	let cents = 0;
	for (const d of claimed) cents += typeof d.data.amount_paid === 'number' ? Math.trunc(d.data.amount_paid) : 0;
	const days = [0, 0, 0, 0, 0, 0, 0];
	for (const d of recent) {
		const at = toDate(d.data.createdAt);
		if (!at || !(d.data.createdAt && typeof d.data.createdAt === 'object')) continue; // Flutter casts to Timestamp
		const diff = Math.floor((now.getTime() - at.getTime()) / 86_400_000);
		if (diff >= 0 && diff < 7) days[6 - diff]++;
	}
	return { total, premium, active, revenue: cents / 100, newUsers: days };
}

const MAX_ACTIVITY = 20000;
const MAX_USERS = 5000;

/** RetentionTab._load: activeDays (collection group, last 35 local days), premium users and the signup cohort, then the calculator. */
export async function loadLegacyRetention(store: Store, now = new Date()): Promise<{ report: RetentionReport; truncated: boolean }> {
	const start = lookbackStart(now);
	const [act, prem, coh] = await Promise.all([
		store.adminQuery({ path: 'activeDays', group: true, where: [['date', '>=', dayKey(start)]], limit: MAX_ACTIVITY }),
		store.adminQuery({ path: 'users', where: [['isPremium', '==', true]], limit: MAX_USERS }),
		store.adminQuery({ path: 'users', where: [['createdAt', '>=', ts(start)]], limit: MAX_USERS })
	]);
	const activity = new Map<string, Set<string>>();
	for (const d of act) {
		const parts = d.path.split('/');
		if (parts.length !== 4 || parts[0] !== 'users') continue;
		const date = typeof d.data.date === 'string' ? d.data.date : d.id;
		if (!activity.has(parts[1])) activity.set(parts[1], new Set());
		activity.get(parts[1])!.add(date);
	}
	const premiumUsers: PremiumUser[] = prem.map((d) => ({ uid: d.id, source: typeof d.data.premiumType === 'string' ? d.data.premiumType : null, expiry: toDate(d.data.subscriptionExpiry) }));
	const cohort: CohortUser[] = [];
	for (const d of coh) {
		const created = toDate(d.data.createdAt);
		if (created) cohort.push({ uid: d.id, createdAt: created, isPremium: d.data.isPremium === true });
	}
	const report = buildRetention({ now, activity, cohort, premiumUids: new Set(premiumUsers.map((p) => p.uid)), premiumUsers });
	return { report, truncated: act.length >= MAX_ACTIVITY || prem.length >= MAX_USERS || coh.length >= MAX_USERS };
}
