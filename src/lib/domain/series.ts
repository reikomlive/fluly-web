// Series of lessons (utils/show_playlist_bottom_sheet.dart): the episodes a video series card opens in its sheet, and one card per series
// in a row (deduplicateSeries).
import type { LessonCard } from './card';
import { isTatoebaCard } from './tatoeba-id';
import { isVideoCard } from './video-identity';

/** The group a lesson belongs to: its series, or its level when it has none (the app's `seriesId ?? "level_<difficulty>"`). */
export const seriesKey = (c: Pick<LessonCard, 'seriesId' | 'difficulty'>): string => c.seriesId ?? `level_${c.difficulty}`;

/** Video lessons that belong to a series open the episodes sheet instead of the lesson. */
export const isSeriesVideo = (c: LessonCard): boolean => (c.seriesId ?? '') !== '' && isVideoCard(c);

/** Text lessons of a series (the Guided Lessons of a level, a course, a book's chapters) open the series like a video does; Tatoeba has its own playlists. */
export const isSeriesText = (c: Pick<LessonCard, 'id' | 'seriesId' | 'genre'>, isText: boolean): boolean => isText && (c.seriesId ?? '') !== '' && !(c.seriesId ?? '').startsWith('ai_generated_') && !isTatoebaCard(c);

/** showPlaylistBottomSheet: the lessons of the same series in `pool`, each once, ordered by their index in the series (a stable sort). */
export function episodesOf(current: LessonCard, pool: Iterable<LessonCard>): LessonCard[] {
	const key = seriesKey(current);
	const seen = new Set<string>();
	const episodes: LessonCard[] = [];
	for (const l of pool) {
		if (seriesKey(l) !== key || seen.has(l.id)) continue;
		seen.add(l.id);
		episodes.push(l);
	}
	return sortEpisodes(episodes);
}

/** A series' own cards (the build's series file), each once, by index in the series; `episodesOf` for a pool that mixes series. */
export const seriesEpisodes = (cards: Iterable<LessonCard>): LessonCard[] => {
	const seen = new Set<string>();
	return sortEpisodes([...cards].filter((c) => !seen.has(c.id) && seen.add(c.id)));
};
const sortEpisodes = (l: LessonCard[]): LessonCard[] => l.sort((a, b) => (a.seriesIndex ?? 0) - (b.seriesIndex ?? 0));

/** deduplicateSeries: lessons without a series stay, a series shows only its first lesson; lessons without an id are skipped. */
export function dedupeSeries<T extends LessonCard>(cards: Iterable<T>): T[] {
	const seen = new Set<string>();
	const out: T[] = [];
	for (const c of cards) {
		if (c.id === '') continue;
		const s = c.seriesId ?? '';
		if (s !== '') {
			if (seen.has(s)) continue;
			seen.add(s);
		}
		out.push(c);
	}
	return out;
}

/**
 * The count line of a playlist or series. Flutter hard-codes "N Videos" for every playlist, Tatoeba's included
 * (show_playlist_bottom_sheet.dart:204, reader_screen_web.dart:3374); the web says "Lessons" when the series has no video in it
 * (a Tatoeba playlist, generated Guided Lessons, a book), and the card of a Tatoeba playlist has no count (text_lesson_card.dart).
 */
export function playlistCountWord(kind: 'playlist' | 'series', items: readonly Pick<LessonCard, 'mediaKind' | 'type'>[]): 'videos' | 'lessons' {
	return kind === 'series' && items.some((c) => c.mediaKind === 'video' || c.type.toLowerCase() === 'video') ? 'videos' : 'lessons';
}
