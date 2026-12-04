// Browser-side access to the Tatoeba playlists (LessonRepository.fetchTatoebaPlaylists): the sentences of one (native, target) pair are
// one static file built from the Tatoeba releases (scripts/build-tatoeba-playlists.ts); the episodes are cut here (domain/tatoeba-playlists.ts).
// Like Flutter's per-pair cache, the answer of a pair is kept for the session.
import { toCard, type LessonCard } from '$lib/domain/card';
import type { Lesson } from '$lib/domain/lesson';
import { getLangCode } from '$lib/domain/language';
import { buildPlaylists, playlistFileUrl, type PlaylistFile } from '$lib/domain/tatoeba-playlists';

export interface TatoebaSet {
	/** One card per playlist: its first episode, in beginner, intermediate, advanced order (`reps`). */
	reps: LessonCard[];
	/** The episode cards of each playlist by series id (`bySeriesId`), ordered by part. */
	bySeries: Record<string, LessonCard[]>;
	/** Every episode with its text, by lesson id: what the reader opens. */
	lessons: Map<string, Lesson>;
}

/** A card of a Tatoeba episode: the text card of the Home (title, a preview of the sentences, "% known") needs the text on the card. */
function cardOf(lesson: Lesson): LessonCard {
	return { ...toCard(lesson, 'system', false), text: lesson.content };
}

const cache = new Map<string, Promise<TatoebaSet | null>>();

export function loadTatoebaSet(nativeInput: string, targetInput: string, f: typeof fetch = fetch): Promise<TatoebaSet | null> {
	const native = getLangCode(nativeInput);
	const target = getLangCode(targetInput);
	const key = `${native}_${target}`;
	let p = cache.get(key);
	if (!p) {
		p = (async () => {
			const res = await f(playlistFileUrl(native, target)).catch(() => null);
			if (!res?.ok) return null;
			const file = (await res.json().catch(() => null)) as Partial<PlaylistFile> | null;
			if (!file) return null;
			const lessons = new Map<string, Lesson>();
			const reps: LessonCard[] = [];
			const bySeries: Record<string, LessonCard[]> = {};
			for (const pl of buildPlaylists(file, native, target)) {
				const cards = pl.episodes.map(cardOf);
				for (const l of pl.episodes) lessons.set(l.id, l);
				reps.push(cards[0]);
				bySeries[cards[0].seriesId!] = cards;
			}
			return reps.length === 0 ? null : { reps, bySeries, lessons };
		})().catch(() => null);
		cache.set(key, p);
	}
	return p;
}

export function clearTatoebaCache(): void {
	cache.clear();
}
