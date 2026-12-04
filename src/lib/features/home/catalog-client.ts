// Browser-side access to the build-time catalog cards: static/catalog/cards/<lang>/... (see catalog-builder.ts).
// Nothing is downloaded until a screen asks for it, and each screen asks for the smallest piece it needs.
import type { CardManifest, LessonCard, Section } from '../../domain/card';

const cache = new Map<string, Promise<unknown>>();

function get<T>(path: string, fallback: T, f: typeof fetch): Promise<T> {
	let p = cache.get(path) as Promise<T> | undefined;
	if (!p) {
		p = f(path).then((r) => (r.ok ? (r.json() as Promise<T>) : fallback)).catch(() => fallback);
		cache.set(path, p);
	}
	return p;
}
const base = (lang: string) => `/catalog/cards/${encodeURIComponent(lang.toLowerCase())}`;

export const loadManifest = (lang: string, f: typeof fetch = fetch) => get<CardManifest | null>(`${base(lang)}/manifest.json`, null, f);
export const loadPool = (lang: string, f: typeof fetch = fetch) => get<LessonCard[]>(`${base(lang)}/pool.json`, [], f);
/** Every card of the language, newest first (build output cards/<lang>/all.json). Lazy and memoized: only the screens that need the whole catalog ask. */
export const loadAll = (lang: string, f: typeof fetch = fetch) => get<LessonCard[]>(`${base(lang)}/all.json`, [], f);
/** The episodes of a series (build output catalog/series/<lang>/<id>.json, ordered); [] when the series has no file (fewer than two episodes, or not bundled). */
export const loadSeriesEpisodes = (lang: string, seriesId: string, f: typeof fetch = fetch) =>
	get<LessonCard[]>(`/catalog/series/${encodeURIComponent(lang.toLowerCase())}/${encodeURIComponent(seriesId)}.json`, [], f);
/** Every lesson's word counts (RecLesson.freq), fetched only when the vocabulary-coverage term applies (15 or more saved words). */
export const loadAllWords = (lang: string, f: typeof fetch = fetch) => get<Record<string, [number, string]>>(`${base(lang)}/all-words.json`, {}, f);
/** `section` is a Home section or a facet path (`genre/science`, `course/story`: domain/facets.ts). */
export const loadHead = (lang: string, section: Section | string, f: typeof fetch = fetch) => get<LessonCard[]>(`${base(lang)}/${section}/head.json`, [], f);
/** Page numbers start at 1. */
export const loadPage = (lang: string, section: Section | string, page: number, f: typeof fetch = fetch) =>
	get<LessonCard[]>(`${base(lang)}/${section}/${page}.json`, [], f);

export function clearCardCache(): void {
	cache.clear();
}
