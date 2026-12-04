// Reads a whole collection query page by page with a cursor. Flutter reads these lists without a limit (library_screen.dart: every
// playlist; the own-lessons stream: every lesson of the language); a single query here would stop at its page size. A safety cap
// keeps one runaway collection from reading without end.

/** Most documents one list reads (a person with more than this is cut off, newest or most recently updated first). */
export const LIST_CAP = 2000;
export const PLAYLIST_PAGE = 50;
export const OWN_LESSON_PAGE = 100;

export interface PageResult<T, C> {
	items: T[];
	/** The cursor of the next page, or null when this was the last one. */
	next: C | null;
}

export async function readAllPages<T, C>(readPage: (cursor: C | null) => Promise<PageResult<T, C>>, cap = LIST_CAP): Promise<T[]> {
	const out: T[] = [];
	let cursor: C | null = null;
	for (;;) {
		const page: PageResult<T, C> = await readPage(cursor);
		out.push(...page.items);
		if (page.next === null || page.items.length === 0 || out.length >= cap) return out.slice(0, cap);
		cursor = page.next;
	}
}
