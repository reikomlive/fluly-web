// Word lookup. Slice 1 keeps parity with Flutter: the unofficial Google endpoint called from the browser,
// with MyMemory as a fallback (decision D3: move behind a server endpoint in Phase 2).
// The card's other sources (LibreTranslate, dictionary_api_free, MyMemory merged with Google) are at the end of this file.
import { getLangCode } from '../../domain/language';

const cache = new Map<string, string>();

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export async function googleTranslate(text: string, from: string, to: string, f: FetchLike = fetch): Promise<string | null> {
	const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(text)}`;
	const res = await f(url);
	if (!res.ok) return null;
	const data = (await res.json()) as unknown;
	const rows = Array.isArray(data) && Array.isArray(data[0]) ? (data[0] as unknown[]) : [];
	const out = rows.map((r) => (Array.isArray(r) && typeof r[0] === 'string' ? r[0] : '')).join('');
	return out.trim() === '' ? null : out;
}

export async function myMemoryTranslate(text: string, from: string, to: string, f: FetchLike = fetch): Promise<string | null> {
	const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(from)}|${encodeURIComponent(to)}`;
	const res = await f(url);
	if (!res.ok) return null;
	const data = (await res.json()) as { responseData?: { translatedText?: unknown } };
	const t = data.responseData?.translatedText;
	if (typeof t !== 'string' || t.trim() === '' || /MYMEMORY WARNING/i.test(t)) return null;
	return t;
}

/** Returns null when source and target are the same language or nothing could translate it. */
export async function translate(text: string, source: string, target: string, f: FetchLike = fetch): Promise<string | null> {
	if (text.trim() === '') return null;
	const s = getLangCode(source);
	const t = getLangCode(target);
	if (s === t) return null;
	const key = `${s}|${t}|${text}`;
	const hit = cache.get(key);
	if (hit !== undefined) return hit;
	let result: string | null = null;
	try {
		result = await googleTranslate(text, s, t, f);
	} catch {
		result = null;
	}
	if (result === null) {
		try {
			result = await myMemoryTranslate(text, s, t, f);
		} catch {
			result = null;
		}
	}
	if (result !== null) cache.set(key, result);
	return result;
}

// ---- the word card's extra sources (FloatingTranslationCard._loadAllTranslations, TranslationManager) ----
// Flutter shows Google first, then replaces it with a list built from MyMemory, LibreTranslate, Google and dictionary_api_free.

const DICTIONARY_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/';

/**
 * DictionaryService.getDefinition: the first definition of the first meaning from dictionaryapi.dev (the `dictionary_api_free` package
 * only ever asks the English endpoint, whatever the word's language). Public, no key, CORS open: called straight from the browser.
 */
export async function dictionaryDefinition(word: string, f: FetchLike = fetch): Promise<string | null> {
	if (word.trim() === '') return null;
	try {
		const res = await f(`${DICTIONARY_URL}${encodeURIComponent(word.trim().toLowerCase())}`, { signal: AbortSignal.timeout(10_000) });
		if (res.status !== 200) return null;
		const data = (await res.json()) as Array<{ meanings?: Array<{ definitions?: Array<{ definition?: unknown }> }> }>;
		for (const meaning of data[0]?.meanings ?? []) {
			for (const d of meaning.definitions ?? []) if (typeof d.definition === 'string') return d.definition;
		}
		return null;
	} catch {
		return null;
	}
}

export type LibreFn = (text: string, from: string, to: string) => Promise<string | null>;

let libreOff = false;
/**
 * LibreTranslateService.translate. libretranslate.com now refuses every request without an API key (HTTP 400), so Flutter's keyless call
 * never returns anything. The key can only live on the server: the call goes through the `web-tools` function (action `libretranslate`,
 * backend-patches/web-tools-card-sources.patch) for signed-in people, and is skipped for the rest of the session once the server says it has no key or answers with a 4xx.
 */
export const libreTranslate: LibreFn = async (text, from, to) => {
	if (libreOff || text.trim() === '') return null;
	const tools = await import('../web-tools/web-tools').catch(() => null);
	if (!tools) return null;
	try {
		const { webTools } = tools;
		const r = await webTools<{ translation: string | null; configured?: boolean }>('libretranslate', { text, source: from, target: to });
		if (r.configured === false) libreOff = true;
		return typeof r.translation === 'string' && r.translation !== '' ? r.translation : null;
	} catch (e) {
		// A 4xx answer from the server (for example 400 "Unknown action" before the backend patch is applied, or 403) will not change
		// during this visit: stop asking, so a word tap does not make a failing call each time. A guest (no token, nothing was sent), a 5xx and
		// an offline failure may recover and are only skipped this time.
		if (e instanceof tools.WebToolsError && e.reached && e.status >= 400 && e.status < 500) libreOff = true;
		return null;
	}
};
export function resetLibreForTests(): void {
	libreOff = false;
}

/** TranslationManager._processInIsolate. `text` is the lowercased card text. */
export function combineTranslations(a: { text: string; google: string; myMemory: string | null; libre: string | null; dictionary: string | null; isPhrase: boolean }): string {
	const { text, google, myMemory, libre, dictionary, isPhrase } = a;
	const list: string[] = [];
	const clean = (v: string): string => {
		const out = v.trim();
		return text === text.toLowerCase() && !text.includes(' ') ? out.toLowerCase() : out;
	};
	const norm = (v: string) => v.trim().toLowerCase().replaceAll('📖 ', '');
	const isDup = (v: string) => list.some((t) => norm(t) === norm(v));
	if (isPhrase) {
		if (google !== '') list.push(google);
		if (libre && !isDup(libre)) list.push(libre);
		if (myMemory && !isDup(myMemory)) list.push(myMemory);
	} else {
		if (myMemory && !isDup(clean(myMemory))) list.push(clean(myMemory));
		if (libre && !isDup(clean(libre))) list.push(clean(libre));
		if (google !== '' && !isDup(clean(google))) list.push(clean(google));
		if (dictionary) {
			let d = dictionary;
			if (d.length > 3 && d === d.toUpperCase()) d = d[0] + d.slice(1).toLowerCase();
			list.push(d);
		}
	}
	return list.length === 0 ? 'Translation not found.' : list.map((t) => `- ${t}`).join('\n');
}

export interface CardSources {
	myMemory: (text: string) => Promise<string | null>;
	libre: (text: string) => Promise<string | null>;
	dictionary: (text: string) => Promise<string | null>;
}
const quiet = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

/** TranslationManager.getCombinedTranslations: every source in parallel, then the merged list. */
export async function combinedTranslations(text: string, google: string, isPhrase: boolean, s: CardSources): Promise<string> {
	const lower = text.toLowerCase();
	const [myMemory, libre, dictionary] = await Promise.all([quiet(s.myMemory(lower)), quiet(s.libre(lower)), quiet(s.dictionary(lower))]);
	return combineTranslations({ text: lower, google, myMemory, libre, dictionary, isPhrase });
}

/** TranslationManager.getRootTranslation: the dictionary definition of the base form, else MyMemory's translation. null when the base form is the word. */
export async function rootTranslation(baseForm: string, originalText: string, s: CardSources): Promise<string | null> {
	if (baseForm === originalText) return null;
	const [dict, mm] = await Promise.all([quiet(s.dictionary(baseForm)), quiet(s.myMemory(baseForm))]);
	return dict ?? mm;
}

/** The sources bound to one language pair (the card's closures). */
export function cardSources(source: string, target: string, f: FetchLike = fetch): CardSources {
	const s = getLangCode(source);
	const t = getLangCode(target);
	return {
		myMemory: (text) => (s === t ? Promise.resolve(null) : myMemoryTranslate(text, s, t, f)),
		libre: (text) => (s === t ? Promise.resolve(null) : libreTranslate(text, s, t)),
		dictionary: (text) => dictionaryDefinition(text, f)
	};
}
