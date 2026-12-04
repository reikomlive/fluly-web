// Lesson search (screens/discover/library_search_delegate.dart:110-170): the local matches first, then, when there are fewer
// than five, published system lessons found by a `title_lower` prefix query, without repeating a lesson.
import type { LessonCard } from './card';
import type { Lesson } from './lesson';

/** Below this many local matches the Firestore fallback runs. */
export const LOCAL_ENOUGH = 5;
/** `_searchFirestore` ignores a keyword shorter than two characters. */
export const MIN_REMOTE_LENGTH = 2;

/** The keyword the fallback queries with (lower case, trimmed), or null when it should not run. */
export function remoteKeyword(query: string, localCount: number): string | null {
	const k = query.trim().toLowerCase();
	return k.length >= MIN_REMOTE_LENGTH && localCount < LOCAL_ENOUGH ? k : null;
}

/** The Library's own lessons: the query is in the title or the genre. */
export function searchOwn<T extends Pick<LessonCard, 'title' | 'genre'>>(cards: readonly T[], query: string): T[] {
	const q = query.trim().toLowerCase();
	if (q === '') return [];
	return cards.filter((c) => c.title.toLowerCase().includes(q) || c.genre.toLowerCase().includes(q));
}

/** Local hits, then the remote ones that are not already there (by id); a repeated remote id counts once. */
export function mergeResults<T extends Pick<LessonCard, 'id'>>(local: readonly T[], remote: readonly T[]): T[] {
	const seen = new Set(local.map((c) => c.id));
	const out = [...local];
	for (const c of remote) {
		if (seen.has(c.id)) continue;
		seen.add(c.id);
		out.push(c);
	}
	return out;
}

const CATALOG_VIDEO_OWNERS = new Set(['system', 'system_native', 'system_course']);

/** lesson_visibility.dart isEmptyCatalogVideo: a catalogue video with no text gives the learner nothing to read. */
export function isEmptyCatalogVideo(l: Pick<Lesson, 'userId' | 'videoUrl' | 'type' | 'sentences' | 'transcript' | 'content'>): boolean {
	if (!CATALOG_VIDEO_OWNERS.has(l.userId)) return false;
	if ((l.videoUrl?.trim() ?? '') === '') return false;
	if (l.type === 'audio' || l.type === 'podcast') return false;
	return !(l.sentences.length > 0 || l.transcript.length > 0 || l.content.trim() !== '');
}
