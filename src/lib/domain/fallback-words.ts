// Words for the games when the learner has no (or too little) saved vocabulary.
// Word Duel: WordDuelBloc._prepareMatchWords (vocabulary, then lesson tokens translated) and WordDuelService.fetchWordsForSession
// (the built-in list per language). Lingua Squash: LinguaSquashScreen._loadLessonWords with LevelAnalyzerService.
import { tokenizeText } from './language';
import { getLangCode } from './language';
import { STOP_WORDS } from './stopwords-data';

export interface WordPair {
	word: string;
	translation: string;
}

const L = (word: string, translation: string): WordPair => ({ word, translation });
/** WordDuelService._getFallbackForLanguage, verbatim. */
export const BUILTIN_WORDS: Record<string, WordPair[]> = {
	fr: [L('Maintenant', 'Now'), L('Toujours', 'Always'), L('Maison', 'House')],
	es: [L('Tiempo', 'Time'), L('Verdad', 'Truth'), L('Gente', 'People')],
	de: [L('Welt', 'World'), L('Freund', 'Friend'), L('Glück', 'Luck')]
};
const DEFAULT_WORDS: WordPair[] = [L('Learn', 'Apprendre'), L('Success', 'Succès'), L('Game', 'Jeu')];
/** The list for a language; the default list for any other one. */
export const builtinWords = (language: string): WordPair[] => BUILTIN_WORDS[language.trim().toLowerCase()] ?? DEFAULT_WORDS;

const stopSet = (language: string): Set<string> => new Set(STOP_WORDS[getLangCode(language)] ?? []);
const HAS_LETTER = /[\p{L}\p{N}]/u;

/**
 * The candidate words of a text: the reader's tokens longer than 3 characters that are not stop words and not in `exclude`
 * (lowercase), each once. Punctuation and spaces are tokens too, so a token needs a letter.
 */
export function lessonTokens(text: string, language: string, exclude: ReadonlySet<string> = new Set()): string[] {
	const stop = stopSet(language);
	const seen = new Set<string>();
	const out: string[] = [];
	for (const token of tokenizeText(text, language)) {
		const clean = token.trim();
		const key = clean.toLowerCase();
		if (clean.length <= 3 || !HAS_LETTER.test(clean) || stop.has(key) || exclude.has(key) || seen.has(key)) continue;
		seen.add(key);
		out.push(clean);
	}
	return out;
}

// ---- LevelAnalyzerService ----
const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
/** Lessons of the catalog say "beginner", "intermediate" or "advanced": Flutter reads them as B1, which leaves a new learner without lessons. */
const NAMED: Record<string, string> = { BEGINNER: 'A1', INTERMEDIATE: 'B1', ADVANCED: 'C1' };

/** `analyzeLesson` on the difficulty text: the first CEFR level it contains, else its named level, else B1. */
export function analyzeDifficulty(difficulty: string): string {
	const raw = difficulty.trim().toUpperCase();
	return CEFR.find((l) => raw.includes(l)) ?? NAMED[raw] ?? 'B1';
}

/** `isAppropriateForLevel`: the lesson is at most one level away from the learner's. An unknown learner level includes everything. */
export function isAppropriateForLevel(difficulty: string, userLevel: string): boolean {
	const i = CEFR.indexOf(analyzeDifficulty(difficulty));
	const u = CEFR.indexOf(userLevel.trim().toUpperCase());
	if (i === -1 || u === -1) return true;
	return Math.abs(i - u) <= 1;
}

/** `extractWords`: unique tokens of more than 2 characters, not only digits, split on spaces and punctuation. */
export function extractWords(text: string): string[] {
	const out = new Set<string>();
	for (const w of text.split(/[\s.,;:!?«»"“”„()[\]{}\-–—]+/u)) {
		const t = w.trim();
		if (t.length > 2 && !/^\d+$/.test(t)) out.add(t);
	}
	return [...out];
}

/** Words taken in turns from several lists (so one long lesson does not fill the cap), each word once (case-insensitive), at most `cap`. */
export function interleave(lists: ReadonlyArray<readonly string[]>, cap: number): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (let i = 0; out.length < cap && lists.some((l) => i < l.length); i++) {
		for (const l of lists) {
			if (out.length >= cap) break;
			const w = l[i];
			if (w === undefined || seen.has(w.toLowerCase())) continue;
			seen.add(w.toLowerCase());
			out.push(w);
		}
	}
	return out;
}
