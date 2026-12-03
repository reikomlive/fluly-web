// RecommendationSignalService + RecommendationSessionTracker. Reads and writes the same Firestore documents as the mobile apps
// (see src/lib/domain/interest.ts), so a person's interests follow them between web and mobile. Profile and history reads are
// cached for two minutes, as in Flutter; a write drops the cache of that language and of the history.
import type { Backend } from '../../firebase/backend';
import { EMPTY_INTEREST, type InterestProfile } from '../../domain/recommendation';
import {
	OPEN_DELTAS, affinitiesFromDocs, canTrack, interestProfile, languageKey, sessionDeltas, topicWrites,
	type SessionSignals, type TopicLesson
} from '../../domain/interest';

const TTL_MS = 2 * 60 * 1000;
const profileCache = new Map<string, { at: number; profile: InterestProfile }>();
const recentCache = new Map<string, { at: number; ids: Set<string> }>();
const isGuestId = (uid: string) => uid.trim() === '' || uid === 'guest' || uid === 'anon';

export function clearSignalCaches(): void {
	profileCache.clear();
	recentCache.clear();
}

/** loadInterestProfile */
export async function loadInterestProfile(backend: Backend, uid: string, language: string, now: Date = new Date()): Promise<InterestProfile> {
	if (isGuestId(uid) || language.trim() === '') return EMPTY_INTEREST;
	const key = `${uid}:${languageKey(language)}`;
	const hit = profileCache.get(key);
	if (hit && now.getTime() - hit.at < TTL_MS) return hit.profile;
	const docs = await backend.getInterestTopics(uid, languageKey(language)).catch(() => []);
	if (docs.length === 0) return EMPTY_INTEREST;
	const profile = interestProfile(affinitiesFromDocs(docs, now));
	profileCache.set(key, { at: now.getTime(), profile });
	return profile;
}

/** PlacementProfileService.loadTrustedAdaptiveLevel: the placement level, only when its confidence is at least 0.55. */
export async function loadTrustedAdaptiveLevel(backend: Backend, uid: string, language: string, minimumConfidence = 0.55): Promise<string | null> {
	if (isGuestId(uid) || uid.trim() === '' || language.trim() === '') return null;
	const data = await backend.getPlacementProfile(uid, language.toLowerCase()).catch(() => null);
	const confidence = typeof data?.overallConfidence === 'number' ? data.overallConfidence : 0;
	const level = data?.overallLevel == null ? '' : String(data.overallLevel).trim();
	return confidence < minimumConfidence || level === '' ? null : level;
}

/** loadRecentLessonIds */
export async function loadRecentLessonIds(backend: Backend, uid: string, limit = 30): Promise<Set<string>> {
	if (isGuestId(uid)) return new Set();
	const bounded = Math.min(100, Math.max(1, limit));
	const key = `${uid}:${bounded}`;
	const hit = recentCache.get(key);
	if (hit && Date.now() - hit.at < TTL_MS) return hit.ids;
	const ids = new Set(await backend.getRecentLessonIds(uid, bounded).catch(() => []));
	recentCache.set(key, { at: Date.now(), ids });
	return ids;
}

export interface TrackedLesson extends TopicLesson {
	id: string;
	type: string;
	language: string;
}

/** recordVideoOpened (a light interest signal); never rejects. */
export async function recordVideoOpened(backend: Backend, uid: string | null | undefined, lesson: TrackedLesson): Promise<void> {
	if (!canTrack(uid, lesson.id, lesson.type)) return;
	await write(backend, uid as string, lesson, OPEN_DELTAS);
}

/** recordVideoSession: one write per reader session, when the video reader closes. */
export async function recordVideoSession(backend: Backend, uid: string | null | undefined, lesson: TrackedLesson, s: SessionSignals): Promise<void> {
	if (!canTrack(uid, lesson.id, lesson.type)) return;
	if (await write(backend, uid as string, lesson, sessionDeltas(s))) recentCache.clear(); // invalidateActivityHistory
}

async function write(backend: Backend, uid: string, lesson: TrackedLesson, deltas: ReturnType<typeof sessionDeltas>): Promise<boolean> {
	const writes = topicWrites(lesson, deltas);
	if (writes.length === 0) return false;
	const ok = await backend.writeInterestTopics(uid, languageKey(lesson.language), writes.map((w) => ({ docId: w.docId, topic: w.topic, increments: { ...w.increments } }))).catch(() => false);
	if (ok) profileCache.delete(`${uid}:${languageKey(lesson.language)}`);
	return ok;
}

/** RecommendationSessionTracker: coarse engagement of one reader session, kept in memory. Active time stops while the page is hidden. */
export class SessionTracker {
	private elapsedMs = 0;
	private startedAt: number | null;
	private finished = false;
	private looked = new Set<string>();
	private unknown = new Set<string>();

	constructor(private readonly clock: () => number = () => Date.now()) {
		this.startedAt = clock();
	}

	get readerSeconds(): number {
		return Math.floor((this.elapsedMs + (this.startedAt === null ? 0 : this.clock() - this.startedAt)) / 1000);
	}
	get vocabularyLookups(): number {
		return this.looked.size;
	}
	get unknownVocabularyLookups(): number {
		return this.unknown.size;
	}

	recordVocabularyLookup(cleanWordId: string, wasKnown: boolean): void {
		const key = cleanWordId.trim().toLowerCase();
		if (key === '') return;
		this.looked.add(key);
		if (!wasKnown) this.unknown.add(key);
	}

	pause(): void {
		if (this.startedAt !== null) {
			this.elapsedMs += this.clock() - this.startedAt;
			this.startedAt = null;
		}
	}
	resume(): void {
		if (this.startedAt === null && !this.finished) this.startedAt = this.clock();
	}

	/** The signals of the session, once; null when it was already finished. */
	finish(listeningSeconds: number, wordsLearned: number, completed: boolean): SessionSignals | null {
		if (this.finished) return null;
		this.finished = true;
		this.pause();
		return {
			readerSeconds: this.readerSeconds,
			listeningSeconds,
			vocabularyLookups: this.vocabularyLookups,
			unknownVocabularyLookups: this.unknownVocabularyLookups,
			wordsLearned,
			completed
		};
	}
}
