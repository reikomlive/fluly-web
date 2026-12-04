// The ids of the Tatoeba playlist episodes (`tatoeba_<lang>_<band>_part<N>`), kept apart from tatoeba-playlists.ts so the screens that only
// recognise one (the reader, the cards) do not load the playlist builder.
export type TatoebaBand = 'beginner' | 'intermediate' | 'advanced';

/** `tatoeba_<lang>_<band>_part<N>` to its parts, or null for any other id. */
export function parseTatoebaId(id: string): { target: string; band: TatoebaBand; part: number } | null {
	const m = /^tatoeba_([a-z0-9-]+)_(beginner|intermediate|advanced)_part(\d+)$/.exec(id);
	return m ? { target: m[1], band: m[2] as TatoebaBand, part: Number(m[3]) } : null;
}

/** A card of a Tatoeba playlist episode (what GuidedCoursesSection builds a TextLessonCard for: `lesson.source == 'tatoeba'`). */
export const isTatoebaCard = (c: { id: string; genre: string }): boolean => c.genre === 'sentence_practice' && parseTatoebaId(c.id) !== null;
