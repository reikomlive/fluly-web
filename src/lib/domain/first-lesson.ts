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
