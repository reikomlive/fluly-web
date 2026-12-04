// Pure TypeScript port of packages/learning_core/lib/src/recommendation/recommendation_engine.dart,
// recommendation_interest_profile.dart and topic_synonyms.dart. Same constants and scoring formula.
// Differences, by design: lessons arrive as light cards whose `text` is a sample of the content (the first
// characters), not the whole transcript, so the vocabulary-coverage term is an estimate; the behavioural
// interest profile (RecommendationSignalService, see interest.ts and features/recommendation/signals.ts) is passed in by the caller; it is empty for guests.
import { getLangCode } from './language';
import { TOPIC_SYNONYMS } from './topic-synonyms-data';
import type { VocabularyItem } from './vocabulary';

export interface RecLesson {
	id: string;
	title: string;
	genre: string;
	seriesTitle: string | null;
	tags: string[];
	metadata: Record<string, unknown>;
	difficulty: string;
	/** ISO date or null (Flutter substitutes "now", i.e. age 0). */
	createdAt: string | null;
	/** The metadata values joined and lower-cased (`lesson.metadata.values.map(toString).join(' ')`), when the caller has no `metadata` map (cards). */
	metaText?: string;
	/** The lesson text used for vocabulary coverage (own and community lessons carry it whole). */
	text: string;
	/** Catalog lessons: the build-time word counts instead of the text (`total` tokens, the most frequent words with their counts). */
	freq?: WordFrequencies;
}

export interface WordFrequencies {
	total: number;
	counts: ReadonlyMap<string, number>;
}

const parsedFreq = new WeakMap<object, WordFrequencies>();
/** Parses one entry of `<lang>/all-words.json`: [token count, "word count word count ..."]. */
export function parseWordFrequencies(entry: unknown): WordFrequencies | undefined {
	if (!Array.isArray(entry) || typeof entry[0] !== 'number' || typeof entry[1] !== 'string') return undefined;
	const hit = parsedFreq.get(entry);
	if (hit) return hit;
	const parts = entry[1] === '' ? [] : entry[1].split(' ');
	const counts = new Map<string, number>();
	for (let i = 0; i + 1 < parts.length; i += 2) counts.set(parts[i], Number(parts[i + 1]) || 0);
	const parsed = { total: entry[0], counts };
	parsedFreq.set(entry, parsed);
	return parsed;
}

export interface RecUser {
	currentLanguage: string;
	languageLevels: Record<string, string>;
	topics: string[];
	learningGoal: string | null;
}

export type InterestProfile = { affinityFor(l: RecLesson): number; /** The raw topic weights (the today plan pins its lesson against them). */ topicAffinities?: ReadonlyMap<string, number> };
export const EMPTY_INTEREST: InterestProfile = { affinityFor: () => 0 };

const LEVEL_TIER: Record<string, number> = {
	beginner: 0, newcomer: 0, elementary: 1, intermediate: 2, 'upper intermediate': 3, 'upper-intermediate': 3,
	advanced: 4, proficient: 5, native: 5
};
const LEVEL_LABELS = ['upper intermediate', 'upper-intermediate', 'intermediate', 'elementary', 'proficient', 'beginner', 'newcomer', 'advanced', 'native'];
const CEFR_TIER: Record<string, number> = { a1: 0, a2: 1, b1: 2, b2: 3, c1: 4, c2: 5 };

const GOAL_FAMILIES: Record<string, string[]> = {
	travel: ['travel', 'trip', 'vacation', 'holiday', 'tourism', 'hotel', 'airport', 'restaurant', 'directions', 'locals', 'voyage', 'viaje', 'vacaciones', 'reis', 'viajar', 'سفر', 'السفر'],
	work: ['work', 'business', 'job', 'career', 'meeting', 'interview', 'professional', 'office', 'travail', 'emploi', 'trabajo', 'negocio', 'عمل', 'العمل'],
	exam: ['exam', 'ielts', 'toefl', 'delf', 'dele', 'test', 'certification', 'university', 'examen', 'examen', 'امتحان'],
	media: ['film', 'films', 'movie', 'movies', 'series', 'subtitles', 'cinema', 'watch', 'television', 'tv', 'music', 'película', 'películas', 'film'],
	connection: ['family', 'partner', 'friend', 'friends', 'locals', 'connect', 'conversation', 'culture', 'famille', 'familia', 'عائلة', 'الأصدقاء']
};
const GOAL_STOP = new Set(['want', 'need', 'learn', 'learning', 'language', 'languages', 'with', 'from', 'this', 'that', 'have', 'love', 'just', 'and', 'for', 'the', 'una', 'para', 'avec', 'dans', 'pour', 'من', 'على', 'مع']);

const TOPIC_BOOST = 8.0;
const BEHAVIORAL_BOOST = 24.0;
const SEEN_PENALTY = 32.0;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

const tokenCache = new Map<string, string[]>();
const SPLITTER = /[^a-zA-ZÀ-ÿĀ-ɏͰ-ԯ؀-ۿ']+/;
function tokens(l: RecLesson): string[] {
	const hit = tokenCache.get(l.id);
	if (hit) return hit;
	const t = l.text.toLowerCase().split(SPLITTER).filter((w) => w.length > 1);
	if (l.id) tokenCache.set(l.id, t);
	return t;
}
export function clearRecommendationCache(): void {
	tokenCache.clear();
}

interface Profile {
	tier: number;
	learnedWordCount: number;
	masteryByWord: Map<string, number>;
}

export function parseTier(value: string | null | undefined): number | null {
	if (value == null) return null;
	const n = value.toLowerCase().trim().replaceAll('_', ' ');
	const cefr = /\b([abc][12])\b/.exec(n)?.[1];
	if (cefr) return CEFR_TIER[cefr];
	if (n in LEVEL_TIER) return LEVEL_TIER[n];
	for (const label of LEVEL_LABELS) if (n.includes(label)) return LEVEL_TIER[label];
	return null;
}
export function lessonTier(l: RecLesson): number | null {
	const direct = parseTier(l.difficulty);
	if (direct !== null) return direct;
	const range = l.metadata.cefrRange;
	return parseTier(range == null ? null : String(range));
}
const tierFromLearnedWords = (c: number) => (c < 1000 ? 0 : c < 2000 ? 1 : c < 4000 ? 2 : c < 8000 ? 3 : c < 16000 ? 4 : 5);
const targetCoverage = (tier: number) => [0.92, 0.88, 0.84, 0.8, 0.76][tier] ?? 0.72;

function itemMastery(item: VocabularyItem): number {
	const status = [0.08, 0.38, 0.58, 0.74, 0.87, 0.96];
	let m = status[clamp(item.status, 0, 5)];
	if (item.reviewCount > 0) m += (clamp(item.reviewCount, 0, 8) / 8) * 0.05;
	if (item.stability >= 7) m += 0.03;
	m -= clamp(item.lapses, 0, 5) * 0.07;
	if (item.timesEncountered > 2) m += 0.02;
	return clamp(m, 0.02, 1.0);
}

function userLevelTier(user: RecUser): number | null {
	const code = getLangCode(user.currentLanguage);
	for (const [k, v] of Object.entries(user.languageLevels)) if (getLangCode(k) === code) return parseTier(v);
	return null;
}

function buildProfile(user: RecUser, vocab: ReadonlyMap<string, VocabularyItem>, inferredLevel?: string | null): Profile {
	const code = getLangCode(user.currentLanguage);
	const mastery = new Map<string, number>();
	const learned = new Set<string>();
	for (const item of vocab.values()) {
		if (getLangCode(item.language) !== code) continue;
		const aliases = new Set([item.word.toLowerCase().trim(), item.baseForm.toLowerCase().trim(), ...item.inflections.map((w) => w.toLowerCase().trim())]);
		aliases.delete('');
		if (item.status > 0) learned.add(item.baseForm.toLowerCase().trim() !== '' ? item.baseForm.toLowerCase().trim() : item.word.toLowerCase().trim());
		const m = itemMastery(item);
		for (const a of aliases) if (m > (mastery.get(a) ?? 0)) mastery.set(a, m);
	}
	const adaptive = parseTier(inferredLevel);
	const explicit = userLevelTier(user);
	const wordTier = tierFromLearnedWords(learned.size);
	const tier = adaptive ?? (explicit === null ? wordTier : wordTier > explicit ? clamp(explicit + 1, 0, 5) : explicit);
	return { tier, learnedWordCount: learned.size, masteryByWord: mastery };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = (kw: string) => new RegExp('\\b' + escapeRe(kw) + '\\b', 'iu');

function topicPatterns(topics: string[]): RegExp[] {
	const out: RegExp[] = [];
	for (const raw of topics) {
		const topic = raw.toLowerCase().trim();
		if (!topic) continue;
		for (const k of TOPIC_SYNONYMS[topic] ?? [topic]) out.push(wordRe(k));
	}
	return out;
}
function goalPatterns(goal: string | null): RegExp[] {
	const g = goal?.toLowerCase().trim() ?? '';
	if (!g) return [];
	const keywords = new Set<string>();
	for (const family of Object.values(GOAL_FAMILIES)) if (family.some((k) => wordRe(k).test(g))) family.forEach((k) => keywords.add(k));
	for (const w of g.split(/[^\p{L}\p{M}\p{N}]+/u)) if (w.length >= 4 && !GOAL_STOP.has(w)) keywords.add(w);
	return [...keywords].map(wordRe);
}

/** RecommendationEngine.isAppropriate */
export function isAppropriate(l: RecLesson, user: RecUser, vocab: ReadonlyMap<string, VocabularyItem>, inferredLevel?: string | null): boolean {
	const t = lessonTier(l);
	if (t === null) return true;
	return t <= buildProfile(user, vocab, inferredLevel).tier;
}

/** Dart's toString of a metadata value: maps print as `{k: v, k2: v2}`, lists as `[a, b]`. */
export function dartString(v: unknown): string {
	if (Array.isArray(v)) return `[${v.map(dartString).join(', ')}]`;
	if (v !== null && typeof v === 'object') return `{${Object.entries(v).map(([k, x]) => `${k}: ${dartString(x)}`).join(', ')}}`;
	return String(v);
}

const num = (v: unknown): number | null => {
	if (typeof v === 'number') return v;
	const n = Number(String(v ?? ''));
	return v == null || String(v).trim() === '' || Number.isNaN(n) ? null : n;
};

/** RecommendationEngine.score: lessons ranked best first. */
export function rankLessons(args: {
	lessons: RecLesson[];
	vocab: ReadonlyMap<string, VocabularyItem>;
	user: RecUser;
	interest?: InterestProfile;
	inferredLevel?: string | null;
	seen?: ReadonlySet<string>;
	now?: Date;
}): RecLesson[] {
	const { lessons, vocab, user } = args;
	if (lessons.length === 0) return [];
	const interest = args.interest ?? EMPTY_INTEREST;
	const seen = args.seen ?? new Set<string>();
	const now = args.now ?? new Date();
	const profile = buildProfile(user, vocab, args.inferredLevel);
	const topics = topicPatterns(user.topics);
	const goals = goalPatterns(user.learningGoal);
	const scored: Array<{ lesson: RecLesson; score: number }> = [];

	for (const lesson of lessons) {
		let score = 0;
		const lt = lessonTier(lesson);
		if (lt !== null) {
			const d = lt - profile.tier;
			if (d === 0) score += 48;
			else if (d === -1) score += 32;
			else if (d < -1) score += 16 + d;
			else if (d === 1) score += profile.learnedWordCount >= 15 ? 10 : -15;
			else score -= 90 + (d - 2) * 30;
		}
		// Coverage: the mastery-weighted share of the lesson's running words the learner knows (every occurrence counts).
		let tokenCount = 0;
		let total = 0;
		let hits = 0;
		if (profile.learnedWordCount >= 15) {
			if (lesson.freq) {
				tokenCount = lesson.freq.total;
				for (const [w, n] of lesson.freq.counts) {
					const m = profile.masteryByWord.get(w);
					if (m !== undefined) {
						total += m * n;
						hits += n;
					}
				}
			} else {
				const toks = tokens(lesson);
				tokenCount = toks.length;
				for (const t of toks) {
					const m = profile.masteryByWord.get(t);
					if (m !== undefined) {
						total += m;
						hits++;
					}
				}
			}
		}
		if (tokenCount > 0) {
			const coverage = total / tokenCount;
			const target = targetCoverage(profile.tier);
			score += clamp(34 - Math.abs(coverage - target) * 75, -40, 34);
			const minimum = clamp(target - 0.22, 0.45, 0.8);
			if (coverage < minimum) score -= (minimum - coverage) * 90;
			if (hits / tokenCount < 0.12) score -= 8;
		}
		const text = [lesson.title, lesson.genre, lesson.seriesTitle ?? '', ...lesson.tags, ...(lesson.metaText !== undefined ? [lesson.metaText] : Object.values(lesson.metadata).map(dartString))].join(' ').toLowerCase();
		if (topics.some((p) => p.test(text))) score += TOPIC_BOOST;
		score += interest.affinityFor(lesson) * BEHAVIORAL_BOOST;
		if (goals.some((p) => p.test(text))) score += 14;
		const created = lesson.createdAt ? Date.parse(lesson.createdAt) : NaN;
		const ageDays = Number.isNaN(created) ? 0 : clamp(Math.floor((now.getTime() - created) / 86_400_000), 0, 365);
		score += ((365 - ageDays) / 365) * 1.5;
		if (seen.has(lesson.id)) score -= SEEN_PENALTY;
		const rate = num(lesson.metadata.speechRateWpm);
		const dur = num(lesson.metadata.durationSeconds);
		if (profile.tier <= 1) {
			if (rate !== null && rate > 145) score -= clamp((rate - 145) / 5, 0, 18);
			if (dur !== null && dur > 900) score -= clamp((dur - 900) / 120, 0, 10);
		}
		scored.push({ lesson, score });
	}

	const below = scored.filter((e) => (lessonTier(e.lesson) ?? -1) <= profile.tier);
	const adjacent = scored.filter((e) => (lessonTier(e.lesson) ?? -1) <= profile.tier + 1);
	const pool = below.length ? below : adjacent.length ? adjacent : scored;
	const cmp = (a: { lesson: RecLesson; score: number }, b: { lesson: RecLesson; score: number }) =>
		b.score !== a.score ? (b.score < a.score ? -1 : 1) : a.lesson.id < b.lesson.id ? -1 : a.lesson.id > b.lesson.id ? 1 : 0;
	pool.sort(cmp);
	const ids = new Set(pool.map((e) => e.lesson.id));
	const rest = scored.filter((e) => !ids.has(e.lesson.id)).sort(cmp);
	return [...pool, ...rest].map((e) => e.lesson);
}
