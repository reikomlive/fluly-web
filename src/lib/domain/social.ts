// Public user cards and the pure rules built on them (leaderboard leagues, recommendations). Only fields that are public on a profile:
// never email, birth date, location or anything private, even though the rules let any signed-in user read the whole users document.

export interface PublicUserCard {
	id: string;
	displayName: string;
	photoUrl: string | null;
	xp: number;
	streakDays: number;
	currentLanguage: string;
	nativeLanguage: string;
	topics: string[];
	lessonsCompleted: number;
	languageLevels: Record<string, string>;
}

/** The only fields the backend copies out of a users document for cards. */
export const PUBLIC_CARD_FIELDS = ['displayName', 'photoUrl', 'xp', 'streakDays', 'currentLanguage', 'nativeLanguage', 'topics', 'lessonsCompleted', 'languageLevels'] as const;

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const s = (v: unknown) => (typeof v === 'string' ? v : '');

export function toPublicCard(id: string, d: Record<string, unknown>): PublicUserCard {
	const levels: Record<string, string> = {};
	if (d.languageLevels && typeof d.languageLevels === 'object') for (const [k, v] of Object.entries(d.languageLevels as object)) levels[k] = String(v);
	return {
		id,
		displayName: s(d.displayName),
		photoUrl: typeof d.photoUrl === 'string' && /^https:\/\//i.test(d.photoUrl) ? d.photoUrl : null,
		xp: n(d.xp),
		streakDays: n(d.streakDays),
		currentLanguage: s(d.currentLanguage),
		nativeLanguage: s(d.nativeLanguage),
		topics: Array.isArray(d.topics) ? d.topics.map(String) : [],
		lessonsCompleted: n(d.lessonsCompleted),
		languageLevels: levels
	};
}

// ---- leagues (LeagueConstants) ----
export type LeagueName = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'obsidian';
export interface LeagueInfo {
	league: LeagueName;
	name: string;
	emoji: string;
	minXp: number;
	maxXp: number | null;
}
export const LEAGUES: readonly LeagueInfo[] = [
	{ league: 'bronze', name: 'Bronze', emoji: '🥉', minXp: 0, maxXp: 999 },
	{ league: 'silver', name: 'Silver', emoji: '🥈', minXp: 1000, maxXp: 2499 },
	{ league: 'gold', name: 'Gold', emoji: '🥇', minXp: 2500, maxXp: 4999 },
	{ league: 'platinum', name: 'Platinum', emoji: '💿', minXp: 5000, maxXp: 9999 },
	{ league: 'diamond', name: 'Diamond', emoji: '💎', minXp: 10000, maxXp: 24999 },
	{ league: 'obsidian', name: 'Obsidian', emoji: '🔮', minXp: 25000, maxXp: null }
];
export const PROMOTION_COUNT = 3;
export const DEMOTION_COUNT = 3;

export function leagueFromXp(xp: number): LeagueInfo {
	for (const info of [...LEAGUES].reverse()) if (xp >= info.minXp) return info;
	return LEAGUES[0];
}

export type LeaderboardQuery = { kind: 'league'; minXp: number; maxXp: number } | { kind: 'language'; language: string };
/** `leagueQuery`: xp between the league's bounds (obsidian: up to 9,999,999), best first, 30 per page. */
export const leagueQuery = (info: LeagueInfo): LeaderboardQuery => ({ kind: 'league', minXp: info.minXp, maxXp: info.maxXp ?? 9_999_999 });
export const languageQuery = (language: string): LeaderboardQuery => ({ kind: 'language', language });
export const leaderboardPageSize = (q: LeaderboardQuery) => (q.kind === 'league' ? 30 : 50);

// ---- recommendations (RecommendationEngine) ----
export interface Learner {
	id: string;
	currentLanguage: string;
	nativeLanguage: string;
	topics: string[];
	lessonsCompleted: number;
}

export function recommendationScore(me: Learner, c: Learner): number {
	let score = 0;
	if (c.nativeLanguage === me.currentLanguage) score += 10; // language exchange
	if (c.currentLanguage === me.currentLanguage) score += 5; // study buddies
	score += me.topics.filter((t) => c.topics.includes(t)).length * 2; // shared interests
	score += c.lessonsCompleted * 0.1; // social proof
	return score;
}

export type RecommendationReason = 'native' | 'learning' | 'interests';
export function recommendationReason(me: Learner, them: Learner): RecommendationReason {
	if (them.nativeLanguage === me.currentLanguage) return 'native';
	if (them.currentLanguage === me.currentLanguage) return 'learning';
	return 'interests';
}

/** The candidates the journey shows: not me, with a name, best score first (Dart's sort is stable too). */
export function rankCandidates(me: Learner, candidates: PublicUserCard[]): PublicUserCard[] {
	return candidates
		.filter((u) => u.id !== me.id && u.displayName.trim() !== '')
		.map((u, i) => ({ u, i, score: recommendationScore(me, u) }))
		.sort((a, b) => b.score - a.score || a.i - b.i)
		.map((x) => x.u);
}

// ---- weekly quests (JourneyScreen._buildQuests) ----
export interface Quest {
	id: 'vocabulary' | 'streak' | 'xp_milestone';
	label: string;
	description: string;
	current: number;
	total: number;
	xp: number;
}
export function weeklyQuests(a: { wordsThisWeek: number; streakDays: number; xp: number }): Quest[] {
	return [
		{ id: 'vocabulary', label: 'Learn 60 words this week', description: 'Tap on new words in lessons and mark them as "Learning" to build your vocabulary bank.', current: a.wordsThisWeek, total: 60, xp: 1 },
		{ id: 'streak', label: '7 Day Streak', description: 'Maintain your learning momentum! Complete any activity daily to keep the fire burning.', current: Math.min(7, Math.max(0, a.streakDays)), total: 7, xp: 100 },
		{ id: 'xp_milestone', label: 'Earn 100 XP Milestone', description: 'Do any activity like listening, reading, or talking to earn XP and reach this milestone.', current: Math.trunc(a.xp % 100), total: 100, xp: 25 }
	];
}

export function greeting(name: string, hour: number): string {
	return `${hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, ${name.split(' ')[0]}!`;
}

// ---- StreakTracker.resetLabel / streakStatusLabel ----
export function resetLabel(now: Date): string {
	const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
	const minutes = Math.trunc((end - now.getTime()) / 60000);
	if (minutes <= 0) return 'Resets soon';
	if (minutes >= 60) {
		const m = minutes % 60;
		return m > 0 ? `${Math.trunc(minutes / 60)}h ${m}m left` : `${Math.trunc(minutes / 60)}h left`;
	}
	return `${minutes}m left`;
}

export function streakStatusLabel(streakDays: number, practicedToday: boolean, now: Date): string {
	if (streakDays <= 0) return 'Start your streak today!';
	return practicedToday ? `🔥 ${streakDays} day streak · ${resetLabel(now)}` : `Your ${streakDays} day streak is ready when you are · ${resetLabel(now)}`;
}
