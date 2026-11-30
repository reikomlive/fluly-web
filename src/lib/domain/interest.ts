// Port of the behavioural interest profile of the Flutter recommender:
//   packages/learning_core/lib/src/recommendation/recommendation_interest_profile.dart  (topic keys, affinityFor)
//   packages/shared_ui/lib/services/recommendation/recommendation_signal_service.dart    (what is read, how it decays, what a session adds)
// Same Firestore documents as the apps: users/{uid}/recommendationProfiles/{language}/topics/{topic_with_underscores}, so web and mobile share one
// profile. No raw words or text are ever stored there, only coarse per-topic counters.
import type { InterestProfile, RecLesson } from './recommendation';

const GENERIC_TOPICS = new Set([
	'general', 'video', 'videos', 'audio', 'text', 'lesson', 'lessons', 'course', 'courses', 'learning', 'language', 'languages', 'beginner',
	'intermediate', 'advanced', 'french', 'english', 'spanish', 'arabic', 'german', 'italian', 'japanese', 'chinese', 'korean', 'portuguese',
	'russian', 'with', 'from', 'your', 'this', 'that', 'what', 'when', 'where', 'how', 'learn', 'easy', 'slow', 'normal'
]);

/** RecommendationInterestProfile.normalizeTopicKey */
export function normalizeTopicKey(value: string): string {
	return value
		.toLowerCase()
		.trim()
		.replace(/[.,;:!?()[\]{}<>/\\|_'"`~!@#$%^&*+=-]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

export type TopicLesson = Pick<RecLesson, 'genre' | 'tags' | 'seriesTitle' | 'title'>;

/** RecommendationInterestProfile.topicKeysForLesson: at most 8 keys, explicit topics first, then title words of 4+ characters. */
export function topicKeysForLesson(l: TopicLesson): string[] {
	const keys = new Set<string>();
	const explicit = [l.genre, ...l.tags, ...(l.seriesTitle && l.seriesTitle.trim() !== '' ? [l.seriesTitle] : [])];
	for (const topic of explicit) {
		const key = normalizeTopicKey(topic);
		if (key !== '' && !GENERIC_TOPICS.has(key)) keys.add(key);
		if (keys.size >= 8) break;
	}
	for (const raw of l.title.split(/\s+/)) {
		const word = normalizeTopicKey(raw);
		if (word.length < 4 || GENERIC_TOPICS.has(word)) continue;
		keys.add(word);
		if (keys.size >= 8) break;
	}
	return [...keys];
}

/** RecommendationInterestProfile(topicAffinities).affinityFor: the best three matching affinities, added, at most 1. */
export function interestProfile(topicAffinities: ReadonlyMap<string, number>): InterestProfile {
	return {
		topicAffinities,
		affinityFor(l) {
			const matches = topicKeysForLesson(l)
				.map((k) => topicAffinities.get(k) ?? 0)
				.filter((w) => w > 0)
				.sort((a, b) => b - a);
			return Math.min(1, Math.max(0, matches.slice(0, 3).reduce((sum, v) => sum + v, 0)));
		}
	};
}

const DAY_MS = 86_400_000;

/** `_dateTime`: a Firestore Timestamp ({seconds}), a Date or a parsable string. */
function readTime(raw: unknown): number | null {
	if (raw && typeof raw === 'object') {
		const s = (raw as { seconds?: unknown }).seconds;
		if (typeof s === 'number') return s * 1000 + Math.floor(Number((raw as { nanoseconds?: unknown }).nanoseconds ?? 0) / 1e6);
		if (raw instanceof Date) return raw.getTime();
	}
	if (raw == null) return null;
	const t = Date.parse(String(raw));
	return Number.isNaN(t) ? null : t;
}
const numOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/**
 * `loadInterestProfile`, after the query: the documents come newest interaction first (limit 150). Affinity decays with a 60 day half life,
 * is reduced by up to 30 percent for topics that were often opened and left at once, then squashed with x / (x + 2.5) into [0, 1].
 */
export function affinitiesFromDocs(docs: ReadonlyArray<{ id: string; data: Record<string, unknown> }>, now: Date): Map<string, number> {
	const out = new Map<string, number>();
	for (const { id, data } of docs) {
		const key = normalizeTopicKey(data.topic == null ? id : String(data.topic));
		const raw = numOf(data.affinity);
		if (key === '' || raw <= 0) continue;
		const last = readTime(data.lastInteractionAt);
		const opens = numOf(data.opens);
		const bounces = numOf(data.bounces);
		const bounceRatio = opens <= 0 ? 0 : Math.min(0.6, Math.max(0, bounces / opens));
		// Dart: now.difference(lastInteraction).inDays truncates toward zero
		const ageDays = last === null ? 365 : Math.max(0, Math.trunc((now.getTime() - last) / DAY_MS));
		const decayed = raw * (1 - bounceRatio * 0.5) * Math.pow(0.5, ageDays / 60);
		out.set(key, Math.min(1, Math.max(0, decayed / (decayed + 2.5))));
	}
	return out;
}

/** `_languageKey` */
export function languageKey(language: string): string {
	return language.trim().toLowerCase().replaceAll('_', '-').split('-')[0];
}

/** The document id of a topic (`topic.replaceAll(' ', '_')`). */
export const topicDocId = (topic: string): string => topic.replaceAll(' ', '_');

export interface SessionSignals {
	readerSeconds: number;
	listeningSeconds: number;
	vocabularyLookups: number;
	unknownVocabularyLookups: number;
	wordsLearned: number;
	completed: boolean;
}

export interface TopicDeltas {
	affinity: number;
	opens: number;
	readerSeconds: number;
	listeningSeconds: number;
	vocabularyLookups: number;
	unknownVocabularyLookups: number;
	wordsLearned: number;
	completions: number;
	bounces: number;
}

const clampInt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.trunc(v)));

/** recordVideoOpened: a light interest signal (one open, affinity + 1), split over the lesson's topics. */
export const OPEN_DELTAS: TopicDeltas = { affinity: 1, opens: 1, readerSeconds: 0, listeningSeconds: 0, vocabularyLookups: 0, unknownVocabularyLookups: 0, wordsLearned: 0, completions: 0, bounces: 0 };

/** recordVideoSession: the clamped counters and the affinity they earn (before it is split over the topics). */
export function sessionDeltas(s: SessionSignals): TopicDeltas {
	const readerTime = clampInt(s.readerSeconds, 0, 7200);
	const listeningTime = clampInt(s.listeningSeconds, 0, 7200);
	const lookups = clampInt(s.vocabularyLookups, 0, 100);
	const unknownLookups = clampInt(s.unknownVocabularyLookups, 0, 100);
	const learned = clampInt(s.wordsLearned, 0, 100);
	let affinity = (Math.min(readerTime, 900) / 60) * 0.06 + (Math.min(listeningTime, 900) / 60) * 0.12 + Math.min(lookups, 12) * 0.01 + Math.min(learned, 10) * 0.04;
	if (s.completed) affinity += 1.25;
	return {
		affinity,
		opens: 0,
		readerSeconds: readerTime,
		listeningSeconds: listeningTime,
		vocabularyLookups: lookups,
		unknownVocabularyLookups: unknownLookups,
		wordsLearned: learned,
		completions: s.completed ? 1 : 0,
		bounces: readerTime < 8 && listeningTime < 8 && !s.completed ? 1 : 0
	};
}

export interface TopicWrite {
	docId: string;
	topic: string;
	/** Field increments: affinity is the delta divided by the number of topics, the rest are whole. */
	increments: Omit<TopicDeltas, 'affinity'> & { affinity: number };
}

/** `_writeTopicDeltas`: one merge-set per topic (empty when the lesson has no topics, nothing is written then). */
export function topicWrites(lesson: TopicLesson, d: TopicDeltas): TopicWrite[] {
	const topics = topicKeysForLesson(lesson);
	return topics.map((topic) => ({ docId: topicDocId(topic), topic, increments: { ...d, affinity: d.affinity / topics.length } }));
}

/** `_canTrack`: signed in, a lesson id, and a video. */
export const canTrack = (uid: string | null | undefined, lessonId: string, type: string): boolean =>
	!!uid && uid.trim() !== '' && uid !== 'guest' && lessonId.trim() !== '' && type.toLowerCase() === 'video';
