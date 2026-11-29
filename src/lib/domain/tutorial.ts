// Port of TutorialRepository (shared_ui services/repositories/tutorial_repository.dart) and the step list of
// ReaderScreenWrapper._createTargets. The flags are local preferences in Flutter (SharedPreferences, nothing is stored
// remotely), so on the web they live in the same shared Flutter keys: the browser that Flutter Web used keeps them.
// They do not travel between devices, on mobile or on web.
import type { PrefsStore } from '../storage/prefs';
import type { LessonCard } from './card';

// Marks the strings for the translation scanner (tests/unit/i18n-keys.test.ts); the UI translates them at render time.
const t = (s: string): string => s;

export const FIRST_TIME_TUTORIAL_ACTIVE_KEY = 'first_time_tutorial_active_v1';
export const HOME_TUTORIAL_COMPLETE_KEY = 'has_seen_home_lesson_guide_v1';
export const READER_TUTORIAL_COMPLETE_KEY = 'has_seen_reader_tutorial_v2';
export const LEGACY_READER_TUTORIAL_KEY = 'has_seen_reader_tutorial_v1';

/** Starts the guided flow for a person who has just finished onboarding. */
export function startFirstTimeTutorial(p: PrefsStore): void {
	p.setBool(FIRST_TIME_TUTORIAL_ACTIVE_KEY, true);
	p.setBool(HOME_TUTORIAL_COMPLETE_KEY, false);
	p.setBool(READER_TUTORIAL_COMPLETE_KEY, false);
}

export const shouldShowHomeTutorial = (p: PrefsStore): boolean => p.getBool(FIRST_TIME_TUTORIAL_ACTIVE_KEY) === true && p.getBool(HOME_TUTORIAL_COMPLETE_KEY) !== true;

/** Completes only the Home step; the Reader step stays ready for the lesson opened next. */
export const completeHomeTutorial = (p: PrefsStore): void => p.setBool(HOME_TUTORIAL_COMPLETE_KEY, true);

export const shouldShowReaderTutorial = (p: PrefsStore): boolean => p.getBool(FIRST_TIME_TUTORIAL_ACTIVE_KEY) === true && p.getBool(READER_TUTORIAL_COMPLETE_KEY) !== true;

/** TutorialBloc's CheckTutorialStatus: the overlay is shown when the Reader step has not been seen. */
export const hasSeenTutorial = (p: PrefsStore): boolean => !shouldShowReaderTutorial(p);

/** Finishes the whole first-time flow once the Reader guide ends or is skipped. */
export function markTutorialAsSeen(p: PrefsStore): void {
	p.setBool(HOME_TUTORIAL_COMPLETE_KEY, true);
	p.setBool(READER_TUTORIAL_COMPLETE_KEY, true);
	p.setBool(FIRST_TIME_TUTORIAL_ACTIVE_KEY, false);
	// The legacy marker stays so older builds do not revive their guide.
	p.setBool(LEGACY_READER_TUTORIAL_KEY, true);
}

export const skipFirstTimeTutorial = markTutorialAsSeen;

/** Settings, "Restart Tutorial". */
export function resetTutorial(p: PrefsStore): void {
	p.setBool(FIRST_TIME_TUTORIAL_ACTIVE_KEY, true);
	p.setBool(HOME_TUTORIAL_COMPLETE_KEY, false);
	p.setBool(READER_TUTORIAL_COMPLETE_KEY, false);
	p.remove(LEGACY_READER_TUTORIAL_KEY);
}

/** `_findTutorialLesson`: a real readable lesson, guided ones first, never an audio lesson. */
export function findTutorialLesson(guided: readonly LessonCard[], all: readonly LessonCard[]): LessonCard | null {
	for (const lesson of [...guided, ...all]) if (lesson.id !== '' && lesson.type !== 'audio') return lesson;
	return null;
}

export type CoachStepId = 'word' | 'phrase' | 'mode';
export interface CoachStep {
	id: CoachStepId;
	title: string;
	description: string;
}

/** The Reader's coach marks. The third step (switching the reading view) only exists when the reader has that control. */
export function coachSteps(hasModeSwitch: boolean): CoachStep[] {
	return [
		{ id: 'word', title: t('Tap a word'), description: t('Tap this word to open its translation and save it to your vocabulary.') },
		{ id: 'phrase', title: t('Drag to translate a phrase'), description: t('Press a word, then drag diagonally across the words you want. Release to translate the whole phrase.') },
		...(hasModeSwitch ? [{ id: 'mode' as const, title: t('Change your reading view'), description: t('Use this button whenever you want to switch between paragraph and sentence reading.') }] : [])
	];
}
