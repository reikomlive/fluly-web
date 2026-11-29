// Port of LocalLemmatizer (packages/shared_ui/lib/services/lesson/utils/local_lemmatizer.dart).
// Flutter downloads `lemmatization-<code>.txt.gz` from the `reikomlive/linguaflow-dictionaries` GitHub release at run time (not bundled as an
// asset) and parses `lemma <tab> token` lines into one map; the web builds the same data at build time (scripts/build-lemmas.ts) into
// static per-language files, grouped by lemma so they compress well: `lemma <tab> token <tab> token ...`.
import { getLangCode } from './language';

/** The languages the dictionaries release has a file for (24 files). Other languages never lemmatize, as in Flutter. */
export const LEMMA_LANGUAGES = [
	'ast', 'bg', 'ca', 'cs', 'cy', 'de', 'en', 'es', 'et', 'fa', 'fr', 'ga', 'gd', 'gl', 'gv', 'hu', 'it', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'uk'
] as const;

/** `_parseDictionaryInIsolate`: token (lowercased) to lemma; for a repeated token the last line wins. */
export function parseDictionary(content: string): Map<string, string> {
	const map = new Map<string, string>();
	for (const line of content.split('\n')) {
		if (line.trim() === '') continue;
		const parts = line.split('\t');
		if (parts.length >= 2) map.set(parts[1].trim().toLowerCase(), parts[0].trim());
	}
	return map;
}

/** The build-time file: the same map regrouped by lemma (tokens never contain a tab or newline, they come out of a tab-split line). */
export function groupByLemma(map: ReadonlyMap<string, string>): string {
	const by = new Map<string, string[]>();
	for (const [token, lemma] of map) {
		const list = by.get(lemma);
		if (list) list.push(token);
		else by.set(lemma, [token]);
	}
	return [...by].map(([lemma, tokens]) => `${lemma}\t${tokens.join('\t')}`).join('\n');
}

/** Reads a grouped file back into the token map. */
export function parseGrouped(content: string): Map<string, string> {
	const map = new Map<string, string>();
	for (const line of content.split('\n')) {
		if (line === '') continue;
		const parts = line.split('\t');
		for (let i = 1; i < parts.length; i++) map.set(parts[i], parts[0]);
	}
	return map;
}

/** `getLemma`: the lemma, or the word itself when the language has no dictionary or the word is unknown. */
export function lemmaOf(dictionary: ReadonlyMap<string, string> | null, word: string): string {
	if (!dictionary || dictionary.size === 0) return word;
	return dictionary.get(word.toLowerCase().trim()) ?? word;
}

export const lemmaFile = (language: string): string | null => {
	const code = getLangCode(language);
	return (LEMMA_LANGUAGES as readonly string[]).includes(code) ? `/lemmas/${code}.txt` : null;
};
