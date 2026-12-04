// Port of screens/home/widgets/overlays/smart_fab/recommender/smart_recommender.dart (local scoring, and the candidates and answer of the AI step):
// level, topic, mood, recency, popularity and system-content scores, a -5 penalty for lessons in the recent history,
// then one of the best three. Pure: the clock and the random source are arguments.
import type { LessonCard } from './card';
import { getLangCode } from './language';

export type FinderLevel = 'beginner' | 'intermediate' | 'advanced';

/** The six mood chips (emoji, English label). The label is also the mood text the scoring reads. */
export const MOODS: ReadonlyArray<readonly [emoji: string, label: string]> = [
	['🎯', 'Challenge me'],
	['🎵', 'Something fun'],
	['📖', 'Short & quick'],
	['🔥', 'I feel motivated'],
	['😴', 'Easy mode today'],
	['🌍', 'Real-world topic']
];

/** `_normalizeLevel`: CEFR codes and words to the three bands, intermediate when unknown. */
export function normalizeLevel(raw: string): FinderLevel {
	const l = raw.toLowerCase();
	if (l.includes('a1') || l.includes('a2') || l.includes('begin')) return 'beginner';
	if (l.includes('b1') || l.includes('b2') || l.includes('inter')) return 'intermediate';
	if (l.includes('c1') || l.includes('c2') || l.includes('adv')) return 'advanced';
	return 'intermediate';
}

/** `_adaptiveLevel`: the trusted placement level, else the profile level for the language, else intermediate. */
export function adaptiveLevel(args: { inferredLevel: string | null; level: string | null }): FinderLevel {
	return normalizeLevel(args.inferredLevel ?? args.level ?? 'intermediate');
}

export interface ScoreInput {
	level: FinderLevel;
	topics: readonly string[];
	/** The chosen chip or the typed text. */
	mood: string;
	/** Lessons in the recent history (-5). */
	seen: ReadonlySet<string>;
	now?: Date;
}

export interface Scored {
	card: LessonCard;
	score: number;
}

const DAY_MS = 86_400_000;
const FUN_GENRES = ['music', 'culture', 'humor', 'comedy'];

/**
 * Whether a lesson is short: `type == text && content.length < 800` in the app. A catalog card has no text (only cards of the person's
 * own Firestore lessons do), so there a duration of five minutes or less stands in for it.
 */
export function isShort(c: LessonCard): boolean {
	if (c.text !== undefined) return c.type === 'text' && c.text.length < 800;
	return c.durationSeconds !== null && c.durationSeconds <= 300;
}

function scoreOne(l: LessonCard, i: ScoreInput, now: Date): number {
	let s = 0;
	const level = normalizeLevel(l.difficulty);
	const genre = l.genre.toLowerCase();
	if (level === i.level) s += 3;
	const topics = i.topics.map((t) => t.trim().toLowerCase()).filter((t) => t !== '');
	if (topics.some((t) => genre.includes(t) || l.tags.some((tag) => tag.toLowerCase().includes(t)))) s += 4;
	const m = i.mood.toLowerCase();
	if (m !== '') {
		if ((m.includes('short') || m.includes('quick')) && isShort(l)) s += 3;
		if ((m.includes('fun') || m.includes('motivat')) && FUN_GENRES.some((g) => genre.includes(g))) s += 2;
		if (m.includes('challenge') && level === 'advanced') s += 2;
		if (m.includes('easy') && level === 'beginner') s += 2;
		if ((m.includes('news') || m.includes('real')) && genre.includes('news')) s += 3;
		if (genre.split(' ').some((w) => w.length > 3 && m.includes(w))) s += 2;
	}
	const created = l.createdAt ? Date.parse(l.createdAt) : Number.NaN;
	if (!Number.isNaN(created)) {
		const daysOld = Math.trunc((now.getTime() - created) / DAY_MS);
		if (daysOld < 30) s += 1;
		if (daysOld < 7) s += 1;
	}
	// Likes and views are not part of a catalog card, so the popularity terms (min(likes/20, 2) and min(views/100, 1)) are 0 here.
	if (l.owner.startsWith('system')) s += 0.5;
	if (i.seen.has(l.id)) s -= 5;
	return s;
}

/** `_score`: every lesson of the language (all of them when none matches), best first. */
export function scoreLessons(cards: readonly LessonCard[], language: string, input: ScoreInput): Scored[] {
	const code = language.trim() === '' ? '' : getLangCode(language);
	let pool = code ? cards.filter((c) => getLangCode(c.language) === code) : [...cards];
	if (pool.length === 0) pool = [...cards];
	const now = input.now ?? new Date();
	return pool.map((card) => ({ card, score: scoreOne(card, input, now) })).sort((a, b) => b.score - a.score);
}

/** `_randomFromTop`: one of the best three. */
export function pickFromTop(scored: readonly Scored[], rng: () => number = Math.random): Scored | null {
	const top = scored.slice(0, Math.min(3, scored.length));
	return top.length === 0 ? null : top[Math.floor(rng() * top.length)];
}

/** Why a lesson was picked (`_buildReasoning`, as parts the view translates). */
export type Reason = { kind: 'level'; level: FinderLevel } | { kind: 'topic'; genre: string } | { kind: 'mood'; mood: string } | { kind: 'system' };

export function reasonsFor(card: LessonCard, input: Pick<ScoreInput, 'level' | 'topics' | 'mood'>): Reason[] {
	const out: Reason[] = [];
	if (normalizeLevel(card.difficulty) === input.level) out.push({ kind: 'level', level: input.level });
	const genre = card.genre.toLowerCase();
	if (input.topics.some((t) => t.trim() !== '' && genre.includes(t.trim().toLowerCase()))) out.push({ kind: 'topic', genre: card.genre });
	if (input.mood.trim() !== '') out.push({ kind: 'mood', mood: input.mood.trim() });
	if (card.owner.startsWith('system')) out.push({ kind: 'system' });
	return out;
}

export interface Recommendation {
	card: LessonCard;
	score: number;
	reasons: Reason[];
	/** Set when the AI chose the lesson: its one-sentence reason (empty when it gave none). */
	aiReason?: string;
}

/** `SmartRecommender.recommend` without the AI step: the best local result is shown even when its score is under 2. Null with no lessons. */
export function recommend(cards: readonly LessonCard[], language: string, input: ScoreInput, rng?: () => number): Recommendation | null {
	if (cards.length === 0) return null;
	const picked = pickFromTop(scoreLessons(cards, language, input), rng);
	return picked ? { card: picked.card, score: picked.score, reasons: reasonsFor(picked.card, input) } : null;
}

/** Under this best score the local signal is thin and the AI is asked (`topScore < 2`), when the pool has at least three lessons. */
export const AI_SCORE_BELOW = 2;
export const AI_MIN_POOL = 3;
/** Lessons the AI chooses from (`take(20)`); the server accepts up to 40. */
export const AI_CANDIDATES = 20;

export interface AiPlan {
	local: Recommendation | null;
	/** The best local lessons for the AI to choose from, when the local signal is thin; otherwise null. */
	candidates: LessonCard[] | null;
}

/** `recommend` with the AI decision: the local pick, and the candidates when the best score is under 2 and the pool has three lessons or more. */
export function recommendPlan(cards: readonly LessonCard[], language: string, input: ScoreInput, rng?: () => number): AiPlan {
	if (cards.length === 0) return { local: null, candidates: null };
	const scored = scoreLessons(cards, language, input);
	const picked = pickFromTop(scored, rng);
	const local = picked ? { card: picked.card, score: picked.score, reasons: reasonsFor(picked.card, input) } : null;
	const thin = scored.length >= AI_MIN_POOL && scored[0].score < AI_SCORE_BELOW;
	return { local, candidates: thin ? scored.slice(0, AI_CANDIDATES).map((x) => x.card) : null };
}

/** `deepRecommend`: twenty lessons of the language (all of them when none matches) in a random order, whatever their score. */
export function deepCandidates(cards: readonly LessonCard[], language: string, rng: () => number = Math.random): LessonCard[] {
	const code = language.trim() === '' ? '' : getLangCode(language);
	let pool = code ? cards.filter((c) => getLangCode(c.language) === code) : [...cards];
	if (pool.length === 0) pool = [...cards];
	for (let i = pool.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		[pool[i], pool[j]] = [pool[j], pool[i]];
	}
	return pool.slice(0, AI_CANDIDATES);
}

export interface AiCandidate {
	id: string;
	title: string;
	genre: string;
	level: string;
	type: string;
}

/** What web-tools accepts of a lesson (ids of 64 word characters, a title, short genre and level); a lesson that does not fit is left out. */
export function toCandidates(cards: readonly LessonCard[]): AiCandidate[] {
	const out: AiCandidate[] = [];
	const seen = new Set<string>();
	for (const c of cards) {
		if (seen.has(c.id)) continue;
		const title = c.title.replace(/\s+/g, ' ').trim().slice(0, 120);
		if (!/^[\w.:~-]{1,64}$/.test(c.id) || title === '') continue;
		seen.add(c.id);
		out.push({ id: c.id, title, genre: c.genre.slice(0, 40), level: c.difficulty.slice(0, 16), type: c.type.slice(0, 12) });
	}
	return out;
}

export type AiChoice = { kind: 'choice'; id: string; reason: string } | { kind: 'off' } | { kind: 'bad' };

/** The server's answer; an id that is not one of the candidates sent is unusable (`candidates.where(id == lessonId)` is empty in the app). */
export function parseChoice(data: unknown, sent: readonly { id: string }[]): AiChoice {
	if (typeof data !== 'object' || data === null || Array.isArray(data)) return { kind: 'bad' };
	const d = data as Record<string, unknown>;
	if (d.configured === false) return { kind: 'off' };
	if (typeof d.lessonId !== 'string' || !sent.some((c) => c.id === d.lessonId)) return { kind: 'bad' };
	return { kind: 'choice', id: d.lessonId, reason: typeof d.reason === 'string' ? d.reason.trim() : '' };
}

/** The recommendation of the AI's choice among `cards`; null when the id is not among them. */
export function aiRecommendation(cards: readonly LessonCard[], choice: { id: string; reason: string }): Recommendation | null {
	const card = cards.find((c) => c.id === choice.id);
	return card ? { card, score: 0, reasons: [], aiReason: choice.reason } : null;
}
