// "Next lesson" for a reader that has no playlist: the next recommended lesson of the saved language and level, from the bundled catalog
// (cards/<lang>/all.json, a static file: no Firestore read). Used by the completion block.
import type { LessonView } from '../../domain/lesson-view';
import { getLangCode } from '../../domain/language';
import { guestLevelKey } from '../../domain/onboarding';
import { pickNextLesson, targetDifficultyFor } from '../../domain/first-lesson';
import { browserPrefs } from '../../storage/prefs';
import { loadAll } from '../home/catalog-client';

export async function findNextLesson(view: LessonView): Promise<{ id: string; title: string } | null> {
	const cards = await loadAll(view.lang);
	if (cards.length === 0) return null;
	// The level the person chose for this language (the quick start or the onboarding saved it), else the lesson's own.
	const level = browserPrefs().getString(guestLevelKey(view.lang)) || view.difficulty || 'A1';
	const next = pickNextLesson(cards, { id: view.id, seriesId: view.seriesId ?? null, seriesIndex: view.seriesIndex ?? null }, view.lang, targetDifficultyFor(level), getLangCode);
	return next ? { id: next.id, title: next.title } : null;
}
