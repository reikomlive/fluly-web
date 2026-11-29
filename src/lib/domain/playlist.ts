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
