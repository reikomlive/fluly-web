// OnboardingMiniLessons.find (onboarding_mini_lessons.dart): alias, exact code, then the base of a regional code.
import { MINI_LESSONS, MINI_LESSON_ALIASES, type MiniLesson } from './mini-lessons-data';

export type { MiniLesson };

export function findMiniLesson(raw: string): MiniLesson | null {
	const code = raw.trim().toLowerCase();
	const resolved = MINI_LESSON_ALIASES[code] ?? code;
	if (MINI_LESSONS[resolved]) return MINI_LESSONS[resolved];
	if (resolved.includes('-')) {
		const base = resolved.split('-')[0];
		return MINI_LESSONS[MINI_LESSON_ALIASES[base] ?? base] ?? null;
	}
	return null;
}

/** Levels offered on the first screen (StepMiniLesson._levels). */
export const LEVEL_OPTIONS: ReadonlyArray<readonly [code: string, name: string, description: string]> = [
	['A1', 'Newcomer', 'I know almost nothing – just starting'],
	['A2', 'Elementary', 'I can handle basic phrases and greetings'],
	['B1', 'Intermediate', 'I can discuss familiar topics with help'],
	['B2', 'Upper Intermediate', 'I can chat confidently on most topics'],
	['C1', 'Advanced', 'I can express myself fluently and precisely'],
	['C2', 'Mastery', 'I understand virtually everything']
];

/** The starter phrase and quiz only run for A1 and A2 (`_handleNext`). */
export const hasStarterPath = (lessonLang: string, level: string) => findMiniLesson(lessonLang) !== null && (level === 'A1' || level === 'A2');
