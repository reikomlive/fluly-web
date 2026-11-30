import { describe, expect, it } from 'vitest';
import type { LessonCard } from '../../src/lib/domain/card';
import { parseVocabularyItem, type VocabularyItem } from '../../src/lib/domain/vocabulary';
import { learnerSignature, pinKey, progressFor, recommendedLesson, recommendationSignature, supportsImmersion, todayPlanUser, todayPlanView } from '../../src/lib/domain/today-plan';

const NOW = new Date(2026, 11, 2, 10, 0, 0);
const ts = (d: Date) => ({ seconds: Math.floor(d.getTime() / 1000), nanoseconds: 0 });
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

function vocab(id: string, over: Record<string, unknown> = {}): VocabularyItem {
	return parseVocabularyItem(
		{ word: id, baseForm: id, language: 'fr', translation: `t-${id}`, status: 1, timesEncountered: 1, reviewCount: 1, stability: 2, difficulty: 5, lastReviewed: hoursAgo(72).toISOString(), createdAt: hoursAgo(200).toISOString(), dueAt: hoursAgo(5).toISOString(), userId: 'u1', ...over },
		id,
		{ userIdFromPath: 'u1' }
	);
}
const card = (id: string, over: Partial<LessonCard> = {}): LessonCard => ({ id, title: `T ${id}`, language: 'fr', type: 'text', owner: 'system_storybooks', imageUrl: null, difficulty: 'A1', genre: '', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: null, createdAtKind: 'missing', mediaKind: 'none', ...over });
const user = (doc: Record<string, unknown> = {}) => todayPlanUser('fr', doc);

describe('progressFor', () => {
	it('the first step is the lesson, then speaking, then the review, then complete', () => {
		const items = [vocab('a'), vocab('b')];
		const none = progressFor({ user: user(), vocabulary: items, now: NOW });
		expect(none).toMatchObject({ reviewGoal: 2, reviewsCompleted: 0, lessonCompleted: false, nextStep: 'lesson', completedSteps: 0 });
		const lesson = progressFor({ user: user({ lastLessonDate: ts(hoursAgo(1)), todayLessonsCompleted: 1 }), vocabulary: items, now: NOW });
		expect(lesson.nextStep).toBe('speaking');
		const spoke = progressFor({ user: user({ lastLessonDate: ts(hoursAgo(1)), todayLessonsCompleted: 1, lastSpeakingPracticeDate: ts(hoursAgo(1)), todaySpeakingPracticesCompleted: 1 }), vocabulary: items, now: NOW });
		expect(spoke).toMatchObject({ nextStep: 'vocabulary', completedSteps: 2 });
		const reviewed = [vocab('a', { timesEncountered: 3, lastReviewed: hoursAgo(1).toISOString(), dueAt: '2099-01-01T00:00:00.000Z' }), vocab('b', { timesEncountered: 2, lastReviewed: hoursAgo(2).toISOString(), dueAt: '2099-01-01T00:00:00.000Z' })];
		const done = progressFor({ user: user({ lastLessonDate: ts(hoursAgo(1)), todayLessonsCompleted: 1, lastPronunciationDate: ts(hoursAgo(1)), todayPronunciationsCompleted: 2 }), vocabulary: reviewed, now: NOW });
		expect(done).toMatchObject({ reviewGoal: 2, reviewsCompleted: 2, nextStep: 'complete', completedSteps: 3, fraction: 1 });
	});
	it('no cards to review counts the vocabulary step as done; other languages and untranslated cards are ignored', () => {
		const p = progressFor({ user: user(), vocabulary: [vocab('x', { language: 'es' }), vocab('y', { translation: '' })], now: NOW });
		expect(p).toMatchObject({ reviewGoal: 0, vocabularyCompleted: true, completedSteps: 1 });
	});
	it('listening counts as the lesson once the daily goal (at most 5 minutes) is met, and yesterday does not count', () => {
		const listened = (minutes: number, at: Date, goal = 15) => progressFor({ user: user({ todayListeningDate: ts(at), todayListeningMinutes: minutes, dailyGoalMinutes: goal }), vocabulary: [], now: NOW }).lessonCompleted;
		expect(listened(5, hoursAgo(1))).toBe(true);
		expect(listened(4, hoursAgo(1))).toBe(false);
		expect(listened(2, hoursAgo(1), 2)).toBe(true);
		expect(listened(9, hoursAgo(30))).toBe(false);
	});
	it('the review goal is capped by the daily limit', () => {
		const items = Array.from({ length: 30 }, (_, i) => vocab(`w${i}`));
		expect(progressFor({ user: user(), vocabulary: items, reviewLimit: 10, now: NOW }).reviewGoal).toBe(10);
	});
});

describe('lesson choice', () => {
	it('immersion lessons only: text, audio, video and AI stories, never a podcast', () => {
		expect(supportsImmersion(card('a', { type: 'text' }))).toBe(true);
		expect(supportsImmersion(card('a', { type: 'video', owner: 'system_native' }))).toBe(true);
		expect(supportsImmersion(card('a', { type: 'audio', owner: 'system_podcast' }))).toBe(false);
		expect(supportsImmersion(card('a', { type: 'quiz' }))).toBe(false);
	});
	it('takes the best ranked lesson of the language that supports immersion', () => {
		const ranked = [card('pod', { type: 'audio', owner: 'system_podcast' }), card('es', { language: 'es' }), card('ok'), card('later')];
		expect(recommendedLesson(ranked, 'fr')?.id).toBe('ok');
		expect(recommendedLesson([], 'fr')).toBeNull();
	});
});

describe('todayPlanView', () => {
	const base = { guest: false, vocabulary: [vocab('a'), vocab('b')], lesson: card('l1'), resumeId: null as string | null, now: NOW };
	const lessonDone = { lastLessonDate: ts(hoursAgo(1)), todayLessonsCompleted: 1 };
	const spokeDone = { lastSpeakingPracticeDate: ts(hoursAgo(1)), todaySpeakingPracticesCompleted: 1 };

	it('lesson step: start lesson, or continue when one was started', () => {
		expect(todayPlanView({ ...base, user: user() })).toMatchObject({ step: 'lesson', action: 'lesson', resume: false, finished: false });
		expect(todayPlanView({ ...base, user: user(), resumeId: 'l1' })).toMatchObject({ action: 'lesson', resume: true });
		// a started lesson that is not in the loaded data still continues
		expect(todayPlanView({ ...base, lesson: null, user: user(), resumeId: 'gone' })).toMatchObject({ action: 'lesson', resume: true, lesson: null });
	});
	it('speaking step after the lesson, review step after speaking', () => {
		expect(todayPlanView({ ...base, user: user(lessonDone) })).toMatchObject({ step: 'speaking', action: 'speaking' });
		expect(todayPlanView({ ...base, user: user({ ...lessonDone, ...spokeDone }) })).toMatchObject({ step: 'vocabulary', action: 'review', reviewCount: 2 });
	});
	it('with no lesson at all, due words are offered and otherwise the library', () => {
		expect(todayPlanView({ ...base, lesson: null, user: user() })).toMatchObject({ action: 'review', reviewCount: 2 });
		expect(todayPlanView({ ...base, lesson: null, vocabulary: [], user: user() })).toMatchObject({ action: 'explore' });
	});
	it('everything done and nothing due: finished', () => {
		const v = todayPlanView({ ...base, vocabulary: [], user: user({ ...lessonDone, ...spokeDone }) });
		expect(v).toMatchObject({ step: 'complete', finished: true, action: 'lesson' });
	});
	it('guests only get the lesson step, whatever the profile says', () => {
		expect(todayPlanView({ ...base, guest: true, user: user({ ...lessonDone, ...spokeDone }) })).toMatchObject({ step: 'lesson', action: 'lesson', reviewCount: 0, finished: false });
	});
});

describe('the day pin (TodayPlanStore)', () => {
	it('uses the same key layout as Flutter', () => {
		expect(pinKey('u1', 'French', 'b1:3:99:7', new Date(2026, 0, 5, 23, 59))).toBe('today_plan_lesson_v3:u1:fr:b1:3:99:7:2026-01-05');
	});
	it('checksums match the Dart implementation (31-multiplier over UTF-16 code units, 31 bits)', () => {
		const interest = { affinityFor: () => 0, topicAffinities: new Map([['travel', 0.33333], ['food', 0.5]]) };
		expect(recommendationSignature({ learner: 'L', interest, seen: new Set(['lesson_b', 'lesson_a']), inferredLevel: 'B1' })).toBe('L:475706462');
		expect(recommendationSignature({ learner: 'x' })).toBe('x:17');
	});
	it('the learner signature changes with the level, the vocabulary and the topics', () => {
		const a = { language: 'fr', levels: { fr: 'A1' }, vocabulary: [vocab('a')], topics: [] as string[], learningGoal: null };
		const s = learnerSignature(a);
		expect(s).toMatch(/^A1:1:\d+$/);
		expect(learnerSignature(a)).toBe(s);
		expect(learnerSignature({ ...a, levels: { fr: 'B1' } })).not.toBe(s);
		expect(learnerSignature({ ...a, vocabulary: [vocab('a', { status: 3 })] })).not.toBe(s);
		expect(learnerSignature({ ...a, topics: ['Travel'] })).not.toBe(s);
		expect(learnerSignature({ ...a, levels: {} }).startsWith('unset:')).toBe(true);
	});
});
