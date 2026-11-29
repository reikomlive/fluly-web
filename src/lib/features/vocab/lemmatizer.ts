// Loads one language's lemma file on demand (never at page load) and keeps it for the session.
import { lemmaFile, lemmaOf, parseGrouped } from '../../domain/lemma';
import { getLangCode } from '../../domain/language';

const loaded = new Map<string, Promise<Map<string, string> | null>>();

export function loadLemmas(language: string, f: typeof fetch = fetch): Promise<Map<string, string> | null> {
	const url = lemmaFile(language);
	if (!url) return Promise.resolve(null);
	const key = getLangCode(language);
	let p = loaded.get(key);
	if (!p) {
		p = (async () => {
			try {
				const res = await f(url);
				return res.ok ? parseGrouped(await res.text()) : null;
			} catch {
				return null; // offline or missing: lemma falls back to the word, like a failed download in Flutter
			}
		})();
		loaded.set(key, p);
		void p.then((m) => m === null && loaded.delete(key));
	}
	return p;
}

/** `LocalLemmatizer().getLemma`, after waiting for the dictionary. */
export async function lemmaFor(language: string, word: string): Promise<string> {
	return lemmaOf(await loadLemmas(language), word);
}
