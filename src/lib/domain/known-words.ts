// "% known" on lesson cards (text_lesson_card.dart + HomeLogic.getLessonStats): the share of the lesson's distinct words whose
// vocabulary status is above 0, and the count of new ones. Words are read with the reader's tokenizer and clean ids, so a card and
// the open lesson agree (Flutter's card splits on spaces and drops non-ASCII letters, which miscounts accented and CJK text).
import { generateCleanId, tokenizeText } from './language';

/** Catalog word lists keep this many distinct words per lesson: the first few hundred cover most of a text, and pages stay small. */
export const CARD_WORD_CAP = 300;

/** A clean id keeps hyphens and apostrophes, so a lone "-" survives: only ids with a letter or a digit count as words. */
const WORDY = /[\p{L}\p{N}]/u;

/** Distinct clean ids in reading order, at most `cap`. */
export function lessonWordIds(text: string, language: string, cap = CARD_WORD_CAP): string[] {
	const out = new Set<string>();
	for (const w of tokenizeText(text, language)) {
		const id = generateCleanId(w);
		if (!WORDY.test(id)) continue;
		out.add(id);
		if (out.size >= cap) break;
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
