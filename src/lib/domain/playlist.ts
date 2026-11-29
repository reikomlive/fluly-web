// /playlist/:type routing rule. The catalog section names are reserved: a section name always means the section.
// `?kind=mine` forces the signed-in person's playlist lookup (for a playlist id that ever equals a section name).
import { SECTIONS, type Section } from './card';

export type PlaylistTarget = { kind: 'section'; section: Section } | { kind: 'playlist'; id: string };

export function resolvePlaylistTarget(type: string, kindParam: string | null): PlaylistTarget {
	if (kindParam !== 'mine' && (SECTIONS as readonly string[]).includes(type)) return { kind: 'section', section: type as Section };
	return { kind: 'playlist', id: type };
}
