// "% known" on lesson cards (text_lesson_card.dart + HomeLogic.getLessonStats): the share of the lesson's distinct words whose
// vocabulary status is above 0, and the count of new ones. Words are read with the reader's tokenizer and clean ids, so a card and
// the open lesson agree (Flutter's card splits on spaces and drops non-ASCII letters, which miscounts accented and CJK text).
import { generateCleanId, tokenizeText } from './language';

/** A clean id keeps hyphens and apostrophes, so a lone "-" survives: only ids with a letter or a digit count as words. */
const WORDY = /[\p{L}\p{N}]/u;

/** Every distinct clean id in reading order (Flutter's getLessonStats counts all of them, however long the lesson). */
export function lessonWordIds(text: string, language: string): string[] {
	const out = new Set<string>();
	for (const w of tokenizeText(text, language)) {
		const id = generateCleanId(w);
		if (!WORDY.test(id)) continue;
		out.add(id);
	}
	return [...out];
}

export interface KnownStats {
	/** Whole percent, rounded down as Flutter's toInt(). */
	percent: number;
	ratio: number;
	newCount: number;
	knownCount: number;
}

export function knownStats(ids: readonly string[], statusOf: (id: string) => number): KnownStats | null {
	if (ids.length === 0) return null;
	let known = 0;
	for (const id of ids) if (statusOf(id) > 0) known++;
	const ratio = known / ids.length;
	return { percent: Math.floor(ratio * 100), ratio, newCount: ids.length - known, knownCount: known };
}
