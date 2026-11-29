// Word lookup. Slice 1 keeps parity with Flutter: the unofficial Google endpoint called from the browser,
// with MyMemory as a fallback (decision D3: move behind a server endpoint in Phase 2).
// LibreTranslate and dictionary_api_free from the Flutter card are not ported in this slice.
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
