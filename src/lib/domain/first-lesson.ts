// Port of services/lesson/first_lesson_picker.dart and the level mapping of StepFirstActivity._loadLesson.
// Cards have no transcript flag, so "lessons with no text are skipped" cannot be applied here (the catalog cards
// only list lessons that have text or media; see ARCHITECTURE.md, onboarding notes).
import type { LessonCard } from './card';

/** 0 beginner, 1 intermediate, 2 advanced, or null when the label is unknown. */
export function difficultyRank(difficulty: string): number | null {
	const label = difficulty.toLowerCase().trim();
	const has = (terms: string[]) => terms.some((t) => label.includes(t));
	if (has(['advanced', 'c1', 'c2', 'mastery'])) return 2;
	if (has(['intermediate', 'b1', 'b2'])) return 1;
	if (has(['beginner', 'newcomer', 'elementary', 'a1', 'a2'])) return 0;
	return null;
}

export type TargetDifficulty = 'beginner' | 'intermediate' | 'advanced';

/** The level label of the learner mapped the way `_loadLesson` does. */
export function targetDifficultyFor(level: string): TargetDifficulty {
	const l = level.toLowerCase();
	if (l.includes('beginner') || l === 'a1' || l === 'a2') return 'beginner';
	if (l.includes('intermediate') || l === 'b1' || l === 'b2') return 'intermediate';
	return 'advanced';
}

/** An exact match, then the nearest easier lesson, then one with no level label; never above the learner's level. */
export function pickFirstLesson(all: LessonCard[], target: string): LessonCard | null {
	const t = difficultyRank(target) ?? 0;
	for (let rank = t; rank >= 0; rank--) {
		for (const lesson of all) if (difficultyRank(lesson.difficulty) === rank) return lesson;
	}
	for (const lesson of all) if (difficultyRank(lesson.difficulty) === null) return lesson;
	return null;
}

/** Flutter's source lists in the order StepFirstActivity._loadLesson tries them: course videos, guided, beginner books, native videos. */
export const FIRST_LESSON_OWNERS = ['system_course', 'system', 'system_beginner', 'system_native'] as const;
/** HybridLessonService reads the first 50 lessons of each list. */
export const FIRST_LESSON_LIST_SIZE = 50;

/**
 * StepFirstActivity._loadLesson over the catalog's cards (all.json, newest first): each source list (first 50 lessons of the learner's
 * language) is tried in turn, keeping only the lessons of the learner's own level, and the first list with a match wins.
 */
export function pickFirstLessonFromCatalog(cards: readonly LessonCard[], langCode: string, targetDifficulty: TargetDifficulty, codeOf: (language: string) => string): LessonCard | null {
	const rank = difficultyRank(targetDifficulty);
	for (const owner of FIRST_LESSON_OWNERS) {
		const list = cards.filter((c) => c.owner === owner && codeOf(c.language) === langCode).slice(0, FIRST_LESSON_LIST_SIZE);
		const match = pickFirstLesson(
			list.filter((c) => difficultyRank(c.difficulty) === rank),
			targetDifficulty
		);
		if (match) return match;
	}
	return null;
}

/** The three choices of the landing page's quick start ("Get started"): the saved level code is the app's own CEFR code for that band. */
export const START_LEVELS = [
	{ id: 'beginner', code: 'A1', label: 'Beginner', cefr: 'A1 to A2' },
	{ id: 'intermediate', code: 'B1', label: 'Intermediate', cefr: 'B1 to B2' },
	{ id: 'advanced', code: 'C1', label: 'Advanced', cefr: 'C1 to C2' }
] as const;

/**
 * The lesson the quick start opens: Flutter's first-activity pick (the learner's own level, source lists in order), else the nearest easier
 * lesson of any source in the language (this includes the Firestore-synced guided lessons, which are cards of the same catalog), else null
 * (the caller goes to /home, never a dead end).
 */
export function pickStartLesson(cards: readonly LessonCard[], langCode: string, target: TargetDifficulty, codeOf: (language: string) => string): LessonCard | null {
	const exact = pickFirstLessonFromCatalog(cards, langCode, target, codeOf);
	if (exact) return exact;
	return pickFirstLesson(
		cards.filter((c) => c.owner.startsWith('system') && codeOf(c.language) === langCode),
		target
	);
}

/**
 * What a guest is offered after finishing a lesson: the next episode of its series, else the lesson that follows it in the learner's level
 * (same source lists as the first pick), else the first lesson of the level that is not this one. Never the current lesson.
 */
export function pickNextLesson(cards: readonly LessonCard[], current: Pick<LessonCard, 'id' | 'seriesId' | 'seriesIndex'>, langCode: string, target: TargetDifficulty, codeOf: (language: string) => string): LessonCard | null {
	const inLanguage = cards.filter((c) => codeOf(c.language) === langCode && c.id !== current.id);
	if (current.seriesId && current.seriesIndex != null) {
		const later = inLanguage.filter((c) => c.seriesId === current.seriesId && c.seriesIndex != null && c.seriesIndex > current.seriesIndex!);
		if (later.length) return later.reduce((a, b) => (b.seriesIndex! < a.seriesIndex! ? b : a));
	}
	const rank = difficultyRank(target);
	for (const owner of FIRST_LESSON_OWNERS) {
		const list = cards.filter((c) => c.owner === owner && codeOf(c.language) === langCode).slice(0, FIRST_LESSON_LIST_SIZE).filter((c) => difficultyRank(c.difficulty) === rank);
		const at = list.findIndex((c) => c.id === current.id);
		const next = at >= 0 ? list[at + 1] : list.find((c) => c.id !== current.id);
		if (next) return next;
	}
	return pickFirstLesson(inLanguage.filter((c) => c.owner.startsWith('system')), target);
}
