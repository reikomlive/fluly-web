// Auto-mark while reading (reader_screen_web.dart `_handleSwipeMarking`, `_persistAutoMarkMode`, `_loadUserPreferences`).
// Going to the next sentence marks the words of the sentence just left as Known (status 5) without XP, for the words the mode allows.
import { generateCleanId, tokenizeText } from './language';
import { hasUsableTranslation } from './vocabulary';

/** AutoMarkMode enum order and names (the Firestore field stores the name). */
export const AUTO_MARK_MODES = ['off', 'unknownOnly', 'learningAndNew', 'all'] as const;
export type AutoMarkMode = (typeof AUTO_MARK_MODES)[number];

/** The stored name, or Off for a missing or unknown one (`orElse: () => AutoMarkMode.off`). */
export function parseAutoMarkMode(value: unknown): AutoMarkMode {
	return (AUTO_MARK_MODES as readonly unknown[]).includes(value) ? (value as AutoMarkMode) : 'off';
}

/** The switch in `_handleSwipeMarking`: Unknown only = status 0, Learning and new = 0 to 2, All = anything below Known. */
export function shouldAutoMark(mode: AutoMarkMode, status: number): boolean {
	switch (mode) {
		case 'unknownOnly':
			return status === 0;
		case 'learningAndNew':
			return status <= 2;
		case 'all':
			return status < 5;
		default:
			return false;
	}
}

export interface AutoMarkTarget {
	cleanId: string;
	/** The token as written in the sentence, trimmed (`w.trim()`). */
	word: string;
	translation: string;
}

/**
 * The words of one sentence that get marked. Flutter calls `_updateWordStatus(c, w, vocabulary[c]?.translation ?? '', 5, isAutoMark: true)` for every
 * token the mode allows, and that call returns without writing when the translation is not usable: a word that is not in the vocabulary yet has
 * none, so only saved words (with a translation) are ever marked. A repeated word is marked once (its status is 5 after the first).
 */
export function autoMarkTargets(
	sentence: string,
	language: string,
	mode: AutoMarkMode,
	lookup: (cleanId: string) => { status: number; translation: string } | undefined
): AutoMarkTarget[] {
	if (mode === 'off') return [];
	const out: AutoMarkTarget[] = [];
	const seen = new Set<string>();
	for (const token of tokenizeText(sentence, language)) {
		const cleanId = generateCleanId(token);
		if (cleanId === '' || seen.has(cleanId)) continue;
		const item = lookup(cleanId);
		if (!shouldAutoMark(mode, item?.status ?? 0)) continue;
		seen.add(cleanId);
		if (!item || !hasUsableTranslation(item.translation)) continue;
		out.push({ cleanId, word: token.trim(), translation: item.translation });
	}
	return out;
}
