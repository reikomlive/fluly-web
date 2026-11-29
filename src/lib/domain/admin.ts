// Admin gate and report/bug parsing (AppConstants.isAdmin; AdminService). The same list as `isAdmin()` in firestore.rules, which is what really protects the data:
// this check only decides whether the screen is shown.
export const ADMIN_EMAILS: readonly string[] = ['reikomuk@gmail.com'];
export const isAdmin = (email: string | null | undefined): boolean => !!email && ADMIN_EMAILS.includes(email);

type Raw = Record<string, unknown>;
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const secs = (v: unknown): number | null => (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number' ? (v as { seconds: number }).seconds * 1000 : null);

export const REPORT_TYPES = ['user', 'tutor_profile', 'forum_post', 'forum_comment', 'lesson'] as const;
export interface Report {
	id: string;
	targetId: string;
	reporterId: string;
	reason: string;
	type: string;
	status: string;
	at: number | null;
}
export function parseReport(id: string, m: Raw): Report {
	return { id, targetId: str(m.targetId), reporterId: str(m.reporterId), reason: str(m.reason, 'No reason provided'), type: str(m.type, 'user'), status: str(m.status, 'pending'), at: secs(m.timestamp) ?? secs(m.createdAt) };
}
/** banTarget: only people and tutor profiles can be banned from here (the collection holding the target). */
export const banCollection = (type: string): string | null => (type === 'user' ? 'users' : type === 'tutor_profile' ? 'tutors' : null);

export interface Bug {
	id: string;
	title: string;
	description: string;
	severity: string;
	status: string;
	userEmail: string;
	userId: string;
	deviceInfo: string;
	appVersion: string;
	at: number | null;
}
export function parseBug(id: string, m: Raw): Bug {
	return { id, title: str(m.title, 'No Title'), description: str(m.description, 'No description provided.'), severity: str(m.severity, 'medium'), status: str(m.status, 'open'), userEmail: str(m.userEmail), userId: str(m.userId), deviceInfo: str(m.deviceInfo, 'Unknown'), appVersion: str(m.appVersion, 'Unknown'), at: secs(m.createdAt) };
}
export interface AdminUser {
	id: string;
	displayName: string;
	email: string;
	isPremium: boolean;
	isBanned: boolean;
	xp: number;
}
export const parseAdminUser = (id: string, m: Raw): AdminUser => ({ id, displayName: str(m.displayName), email: str(m.email), isPremium: m.isPremium === true, isBanned: m.isBanned === true, xp: typeof m.xp === 'number' ? m.xp : 0 });

// ---- promo codes (promo_codes_tab.dart) ----
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export interface PromoCode {
	id: string;
	isClaimed: boolean;
	claimedBy: string | null;
	source: string;
	amount: string;
	currency: string;
	expires: string | null;
}
export function parsePromo(id: string, m: Raw): PromoCode {
	return { id, isClaimed: m.isClaimed === true, claimedBy: typeof m.claimedBy === 'string' ? m.claimedBy : null, source: str(m.source, 'manual'), amount: typeof m.amount_paid === 'number' ? String(m.amount_paid / 100) : '0', currency: str(m.currency, 'USD'), expires: typeof m.manual_expires_at === 'string' ? m.manual_expires_at : null };
}
/** `_bulkGenerate`: a custom code only when one is asked for (count 1), else PRO-XXXX. The documents have the keys Flutter writes. */
export function promoCodeDocs(a: { custom: string; count: number; amount: number; currency: string; expiresAt: Date | null; lifetime: boolean; now?: Date; rng?: () => number }): Array<{ id: string; data: Raw }> {
	const rng = a.rng ?? Math.random;
	const now = a.now ?? new Date();
	const out: Array<{ id: string; data: Raw }> = [];
	for (let i = 0; i < a.count; i++) {
		const id = a.custom.trim() && a.count === 1 ? a.custom.trim() : `PRO-${Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(rng() * 32)]).join('')}`;
		out.push({ id, data: { isClaimed: false, createdAt: { $serverTimestamp: true }, createdBy: 'admin', claimedBy: null, source: 'manual_admin', amount_paid: Math.trunc(a.amount * 100), currency: a.currency, purchased_at: now.toISOString(), manual_expires_at: a.lifetime ? null : (a.expiresAt?.toISOString() ?? null) } });
	}
	return out;
}

/** A row of the admin Leaderboard tab (leaderboard_tab.dart): the top 50 users by XP with the figures of the expanded row. */
export interface AdminLeaderboardUser {
	id: string;
	displayName: string;
	/** The legacy public email, when the document still has one; the private profile is read when the row is opened. */
	email: string;
	xp: number;
	isPremium: boolean;
	streakDays: number;
	listeningMinutes: number;
	lessonsCompleted: number;
	currentLanguage: string;
	level: string;
}
const intOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0);
export function parseLeaderboardUser(id: string, m: Raw): AdminLeaderboardUser {
	const lang = typeof m.currentLanguage === 'string' && m.currentLanguage !== '' ? m.currentLanguage : '--';
	const levels = m.languageLevels && typeof m.languageLevels === 'object' ? (m.languageLevels as Raw) : {};
	const level = typeof levels[lang] === 'string' ? (levels[lang] as string) : 'A1';
	return {
		id,
		displayName: typeof m.displayName === 'string' && m.displayName !== '' ? m.displayName : 'Unknown',
		email: typeof m.email === 'string' ? m.email : '',
		xp: intOf(m.xp),
		isPremium: m.isPremium === true,
		streakDays: intOf(m.streakDays),
		listeningMinutes: intOf(m.totalListeningMinutes),
		lessonsCompleted: intOf(m.lessonsCompleted),
		currentLanguage: lang,
		level
	};
}
/** `int.tryParse(text) ?? 0`, and never below zero: the dialog sets a new XP total (0 resets). */
export function parseXpInput(text: string): number {
	const t = text.trim();
	if (!/^[+-]?\d+$/.test(t)) return 0;
	const n = parseInt(t, 10);
	return Number.isSafeInteger(n) ? Math.max(0, n) : 0;
}
