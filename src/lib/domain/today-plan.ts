// Port of TodayPlanEngine (packages/learning_core/lib/src/today/today_plan_engine.dart) and TodayPlanStore's day pin
// (packages/shared_ui/lib/services/today_plan/today_plan_store.dart) with the choice TodayPlanCard makes from them:
// lesson, then speaking, then the vocabulary review, then "complete". Pure.
import type { LessonCard } from './card';
import { toRec } from './card';
import { getLangCode } from './language';
import { isAppropriate, type InterestProfile, type RecUser } from './recommendation';
import { dailyQueueForLanguage, DEFAULT_DAILY_LIMIT, isDue } from './srs';
import { hasUsableTranslation, type VocabularyItem } from './vocabulary';
import { readDate } from './streak-sync';
import { resolveDisplayLevel } from './xp';

export type TodayPlanStep = 'vocabulary' | 'lesson' | 'speaking' | 'complete';

/** The users/{uid} fields the plan reads (UserModel). */
export interface TodayPlanUser {
	currentLanguage: string;
	lastLessonDate: Date | null;
	todayLessonsCompleted: number;
	dailyGoalMinutes: number;
	todayListeningDate: Date | null;
	todayListeningMinutes: number;
	lastSpeakingPracticeDate: Date | null;
	todaySpeakingPracticesCompleted: number;
	lastPronunciationDate: Date | null;
	todayPronunciationsCompleted: number;
}

const int = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback);

/** The plan's inputs from the stored user document. */
export function todayPlanUser(currentLanguage: string, doc: Record<string, unknown>): TodayPlanUser {
	return {
		currentLanguage,
		lastLessonDate: readDate(doc.lastLessonDate),
		todayLessonsCompleted: int(doc.todayLessonsCompleted),
		dailyGoalMinutes: int(doc.dailyGoalMinutes, 15),
		todayListeningDate: readDate(doc.todayListeningDate),
		todayListeningMinutes: int(doc.todayListeningMinutes),
		lastSpeakingPracticeDate: readDate(doc.lastSpeakingPracticeDate),
		todaySpeakingPracticesCompleted: int(doc.todaySpeakingPracticesCompleted),
		lastPronunciationDate: readDate(doc.lastPronunciationDate),
		todayPronunciationsCompleted: int(doc.todayPronunciationsCompleted)
	};
}

const sameLocalDay = (value: Date | null, other: Date): boolean =>
	value !== null && value.getFullYear() === other.getFullYear() && value.getMonth() === other.getMonth() && value.getDate() === other.getDate();

export interface TodayPlanProgress {
	reviewGoal: number;
	reviewsCompleted: number;
	lessonCompleted: boolean;
	speakingCompleted: boolean;
	vocabularyCompleted: boolean;
	completedSteps: number;
	/** 0..1 */
	fraction: number;
	nextStep: TodayPlanStep;
}

export const TODAY_PLAN_STEPS = 3;

/** TodayPlanEngine.progressFor */
export function progressFor(a: { user: TodayPlanUser; vocabulary: Iterable<VocabularyItem>; reviewLimit?: number; now?: Date }): TodayPlanProgress {
	const now = a.now ?? new Date();
	const language = getLangCode(a.user.currentLanguage);
	const reviewLimit = a.reviewLimit ?? DEFAULT_DAILY_LIMIT;
	const candidates = new Set<string>();
	const reviewedToday = new Set<string>();
	for (const item of a.vocabulary) {
		if (getLangCode(item.language) !== language || !hasUsableTranslation(item.translation)) continue;
		if (isDue(item, now)) candidates.add(item.id);
		if (item.timesEncountered > 1 && sameLocalDay(item.lastReviewed, now)) {
			reviewedToday.add(item.id);
			candidates.add(item.id);
		}
	}
	const reviewGoal = Math.min(reviewLimit, candidates.size);
	let inBoth = 0;
	for (const id of reviewedToday) if (candidates.has(id)) inBoth++;
	const reviewsCompleted = Math.min(reviewGoal, inBoth);

	const u = a.user;
	const lessonToday = sameLocalDay(u.lastLessonDate, now) && u.todayLessonsCompleted > 0;
	const listeningTarget = Math.min(5, Math.max(1, u.dailyGoalMinutes));
	const listenedToday = sameLocalDay(u.todayListeningDate, now) && u.todayListeningMinutes >= listeningTarget;
	const spokeToday =
		(sameLocalDay(u.lastSpeakingPracticeDate, now) && u.todaySpeakingPracticesCompleted > 0) || (sameLocalDay(u.lastPronunciationDate, now) && u.todayPronunciationsCompleted > 0);

	const lessonCompleted = lessonToday || listenedToday;
	const vocabularyCompleted = reviewGoal === 0 || reviewsCompleted >= reviewGoal;
	const completedSteps = (vocabularyCompleted ? 1 : 0) + (lessonCompleted ? 1 : 0) + (spokeToday ? 1 : 0);
	const nextStep: TodayPlanStep = !lessonCompleted ? 'lesson' : !spokeToday ? 'speaking' : !vocabularyCompleted ? 'vocabulary' : 'complete';
	return { reviewGoal, reviewsCompleted, lessonCompleted, speakingCompleted: spokeToday, vocabularyCompleted, completedSteps, fraction: completedSteps / TODAY_PLAN_STEPS, nextStep };
}

/** TodayPlanEngine._supportsImmersion: text, audio, video and AI stories, never a podcast. */
export function supportsImmersion(c: Pick<LessonCard, 'type' | 'owner'>): boolean {
	if (c.owner === 'system_podcast') return false;
	const type = c.type.toLowerCase();
	return type === 'text' || type === 'audio' || type === 'video' || type === 'ai_story';
}

/** TodayPlanEngine.recommendedLesson over lessons already ranked best first (the ranking is the recommendation engine's). */
export function recommendedLesson(ranked: readonly LessonCard[], language: string): LessonCard | null {
	const code = getLangCode(language);
	return ranked.find((c) => c.id !== '' && getLangCode(c.language) === code && supportsImmersion(c)) ?? null;
}

/** TodayPlanEngine.isSuitableLesson (the web has no per-lesson progress, so "finished" never applies). */
export function isSuitableLesson(a: { card: LessonCard; language: string; user: RecUser; vocab: ReadonlyMap<string, VocabularyItem>; inferredLevel?: string | null }): boolean {
	const { card } = a;
	if (card.id === '' || getLangCode(card.language) !== getLangCode(a.language) || !supportsImmersion(card)) return false;
	return isAppropriate(toRec(card), a.user, a.vocab, a.inferredLevel);
}

// ---- the day pin ---------------------------------------------------------------------------------------------

/** TodayPlanStore._prefix: v3 stores a pick against its full learner and activity-signal signature. */
export const PIN_PREFIX = 'today_plan_lesson_v3';

const MASK = 0x7fffffff;
const addString = (checksum: number, value: string): number => {
	for (let i = 0; i < value.length; i++) checksum = (checksum * 31 + value.charCodeAt(i)) & MASK;
	return checksum;
};

/** TodayPlanStore._key: `today_plan_lesson_v3:{uid}:{lang}:{signature}:{yyyy-mm-dd}` (the device's local day). */
export function pinKey(userId: string, language: string, signature: string, day: Date): string {
	const date = `${String(day.getFullYear()).padStart(4, '0')}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
	return `${PIN_PREFIX}:${userId}:${getLangCode(language)}:${signature}:${date}`;
}

/** TodayPlanCard._learnerSignature: the level, and a checksum of the vocabulary, topics, goal and level of the learner. */
export function learnerSignature(a: { language: string; levels: Record<string, string>; vocabulary: Iterable<VocabularyItem>; topics: readonly string[]; learningGoal: string | null }): string {
	const code = getLangCode(a.language);
	const level = Object.entries(a.levels).find(([k]) => getLangCode(k) === code)?.[1];
	const vocab = [...a.vocabulary].filter((i) => getLangCode(i.language) === code).sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
	let checksum = 17;
	for (const i of vocab) {
		checksum = addString(checksum, i.id);
		checksum = (checksum * 31 + i.status * 17 + i.reviewCount * 13 + i.lapses * 7 + i.timesEncountered) & MASK;
	}
	for (const topic of a.topics.map((x) => x.toLowerCase()).sort()) checksum = addString(checksum, topic);
	checksum = addString(checksum, a.learningGoal?.toLowerCase() ?? '');
	// UserModel.currentLevel of the current language
	const stored = Object.entries(a.levels).find(([k]) => k.toLowerCase() === a.language.toLowerCase())?.[1];
	checksum = addString(checksum, a.language === '' ? 'a1 – newcomer' : resolveDisplayLevel(stored).toLowerCase());
	return `${level ?? 'unset'}:${vocab.length}:${checksum}`;
}

/** TodayPlanCard._recommendationSignature: the learner signature plus the interest topics, recently opened lessons and inferred level. */
export function recommendationSignature(a: { learner: string; interest?: InterestProfile; inferredLevel?: string | null; seen?: ReadonlySet<string> }): string {
	let checksum = 17;
	const entries = [...(a.interest?.topicAffinities?.entries() ?? [])].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
	for (const [key, value] of entries) checksum = addString(checksum, `${key}:${value.toFixed(4)}`);
	for (const id of [...(a.seen ?? [])].sort()) checksum = addString(checksum, id);
	checksum = addString(checksum, a.inferredLevel?.toLowerCase() ?? '');
	return `${a.learner}:${checksum}`;
}

// ---- what the card shows ------------------------------------------------------------------------------------

export type TodayPlanAction = 'speaking' | 'review' | 'lesson' | 'explore';

export interface TodayPlanView {
	/** The step the plan is on. */
	step: TodayPlanStep;
	/** Every step done (and nothing left to review). */
	finished: boolean;
	/** What the big button does. */
	action: TodayPlanAction;
	/** Shown under the title (the lesson, or the speaking lesson). */
	lesson: LessonCard | null;
	/** True when the button continues a started lesson. */
	resume: boolean;
	reviewCount: number;
	progress: TodayPlanProgress;
}

/**
 * TodayPlanCard.build: the lesson is the resumable one first (a started lesson wins), else the day's pick. Guests get the lesson step only.
 * `resumeId` is set when a lesson was started and not finished (lesson_resume_v1).
 */
export function todayPlanView(a: {
	guest: boolean;
	user: TodayPlanUser;
	vocabulary: Iterable<VocabularyItem>;
	reviewLimit?: number;
	lesson: LessonCard | null;
	resumeId: string | null;
	now?: Date;
}): TodayPlanView {
	const vocabulary = [...a.vocabulary];
	const reviewLimit = a.reviewLimit ?? DEFAULT_DAILY_LIMIT;
	const progress = progressFor({ user: a.user, vocabulary, reviewLimit, now: a.now });
	const due = a.guest ? [] : dailyQueueForLanguage(vocabulary, a.user.currentLanguage, reviewLimit, a.now);
	const step: TodayPlanStep = a.guest ? 'lesson' : progress.nextStep;
	const lesson = a.lesson;
	const showSpeaking = step === 'speaking' && lesson !== null;
	const showReview = due.length > 0 && (step === 'vocabulary' || (lesson === null && a.resumeId === null && !showSpeaking));
	const finished = step === 'complete' && due.length === 0;
	const action: TodayPlanAction = showSpeaking ? 'speaking' : showReview ? 'review' : lesson === null && a.resumeId === null ? 'explore' : 'lesson';
	return {
		step,
		finished,
		action,
		lesson,
		resume: a.resumeId !== null && (lesson === null || lesson.id === a.resumeId),
		reviewCount: due.length,
		progress
	};
}
