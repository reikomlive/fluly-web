// /playlist/:type routing rule. The catalog section names are reserved: a section name always means the section.
// `?kind=mine` forces the signed-in person's playlist lookup (for a playlist id that ever equals a section name).
import { SECTIONS, type Section } from './card';

export type PlaylistTarget = { kind: 'section'; section: Section } | { kind: 'playlist'; id: string };

export function resolvePlaylistTarget(type: string, kindParam: string | null): PlaylistTarget {
	if (kindParam !== 'mine' && (SECTIONS as readonly string[]).includes(type)) return { kind: 'section', section: type as Section };
	return { kind: 'playlist', id: type };
}

/** Keeps the stored order, drops ids that could not be loaded (Flutter's `_orderLessons`). */
export function orderByStoredIds<T extends { id: string }>(storedIds: readonly string[], found: Iterable<T>): T[] {
	const byId = new Map<string, T>();
	for (const item of found) if (!byId.has(item.id)) byId.set(item.id, item);
	return storedIds.filter((id) => byId.has(id)).map((id) => byId.get(id) as T);
}

/** `movePlaylistItem` (screens/playlist/playlist_ordering.dart): moves one item to the final index `to`; out of range or equal indexes change nothing. Returns a copy. */
export function movePlaylistItem<T>(items: readonly T[], from: number, to: number): T[] {
	const out = [...items];
	if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
	const [item] = out.splice(from, 1);
	out.splice(to, 0, item);
	return out;
}

/**
 * `mergeVisiblePlaylistOrder`: reorders the entries that could be loaded while keeping stored ids that are not available (deleted or not
 * found) where they are. A reordered list that is not exactly a permutation of the visible ids changes nothing.
 */
export function mergeVisiblePlaylistOrder(storedIds: readonly string[], previousVisibleIds: Iterable<string>, reorderedVisibleIds: Iterable<string>): string[] {
	const stored = [...storedIds];
	const visible = new Set(previousVisibleIds);
	const reordered = [...reorderedVisibleIds];
	if (visible.size !== reordered.length || new Set(reordered).size !== reordered.length || !reordered.every((id) => visible.has(id))) return stored;
	let next = 0;
	return stored.map((id) => (visible.has(id) ? reordered[next++] : id));
}

/** `replacePlaylistLessonOrder` input cleaning: trimmed, non-empty, first occurrence wins. */
export function cleanLessonIds(ids: Iterable<string>): string[] {
	return [...new Set([...ids].map((id) => String(id).trim()).filter((id) => id !== ''))];
}

export type PlaylistItemAction = 'play' | 'moveTop' | 'moveUp' | 'moveDown' | 'moveBottom' | 'remove';

/** The final index of a move action (`_showLessonOptions`), or null when the item is already there. */
export function moveTarget(action: Exclude<PlaylistItemAction, 'play' | 'remove'>, index: number, length: number): number | null {
	const to = action === 'moveTop' ? 0 : action === 'moveUp' ? index - 1 : action === 'moveDown' ? index + 1 : length - 1;
	const clamped = Math.min(Math.max(to, 0), length - 1);
	return clamped === index || index < 0 || index >= length ? null : clamped;
}

// The playlist a lesson was opened from travels in the lesson URL, so the reader can show it beside the lesson (client navigation keeps it):
//   ?list=<type>  the /playlist/<type> page it came from (a catalog section or one of the person's playlists)
//   &listkind=mine, &listlang=<code>, &listids=a,b,c  the same options /playlist/<type> takes (kind, lang, ids)
//   &play=1       start playing on arrival (Play all, a series opened from Home)
// The canonical link of a lesson never carries these.
export interface ListRef {
	type: string;
	kind?: string | null;
	lang?: string | null;
	ids?: readonly string[];
}

export function listParams(ref: ListRef): URLSearchParams {
	const p = new URLSearchParams({ list: ref.type });
	if (ref.kind === 'mine') p.set('listkind', 'mine');
	if (ref.lang) p.set('listlang', ref.lang);
	if (ref.ids && ref.ids.length > 0) p.set('listids', ref.ids.join(','));
	return p;
}

/** The lesson URL (path and query) that keeps the playlist context; `play` asks the reader to start playback. */
export function lessonHref(id: string, ref: ListRef | null, play = false): string {
	const p = ref ? listParams(ref) : new URLSearchParams();
	if (play) p.set('play', '1');
	const q = p.toString();
	return `/lesson/${encodeURIComponent(id)}${q ? `?${q}` : ''}`;
}

export function parseListRef(params: URLSearchParams): ListRef | null {
	const type = params.get('list')?.trim();
	if (!type) return null;
	const ids = (params.get('listids') ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 200);
	return { type, kind: params.get('listkind'), lang: params.get('listlang')?.trim() || null, ids };
}

/** A stable key for a list reference (for caching what was loaded). */
export const listKey = (ref: ListRef): string => `${ref.type}|${ref.kind ?? ''}|${ref.lang ?? ''}|${(ref.ids ?? []).join(',')}`;
