// What the reader's playlist panel lists: the playlist the lesson was opened from (?list=, see domain/playlist.ts), else the episodes of the
// lesson's series. Loaded on demand; the last answer is kept so moving from one item to the next does not load the list again.
import type { LessonCard, Section } from '$lib/domain/card';
import { lessonHref, listKey, resolvePlaylistTarget, type ListRef } from '$lib/domain/playlist';
import { episodesOf } from '$lib/domain/series';
import { session } from '$lib/state/session.svelte';
import { loadPool } from '../home/catalog-client';
import { loadOwnPlaylist, loadSectionUntil } from '../playlist/playlist-source';

export interface ListContext {
	kind: 'playlist' | 'series';
	title: string;
	/** True when `title` is one of the app's own names (a catalog section): the panel translates it. */
	titleIsKey?: boolean;
	items: LessonCard[];
	/** Where an item opens: a playlist keeps its context in the URL; a series is found again from the lesson itself. */
	hrefOf: (id: string) => string;
}

let last: { key: string; value: Promise<ListContext | null> } | null = null;

export function resolveListContext(args: { lessonId: string; lang: string; ref: ListRef | null; isVideo: boolean; fallbackTitle: (kind: 'playlist' | 'series') => string }): Promise<ListContext | null> {
	const { lessonId, lang, ref, isVideo } = args;
	if (!ref && !isVideo) return Promise.resolve(null);
	// A series is the same list for each of its episodes; a playlist is one list for every lesson in it.
	const key = ref ? `list|${listKey(ref)}|${lang}` : `series|${lang}`;
	if (last && last.key === key && ref) return last.value;
	const value = ref ? loadPlaylist(ref, lang, lessonId, args.fallbackTitle('playlist')) : loadSeries(lang, lessonId, args.fallbackTitle('series'));
	if (ref) last = { key, value };
	return value;
}

async function loadSeries(lang: string, lessonId: string, fallbackTitle: string): Promise<ListContext | null> {
	const pool = await loadPool(lang);
	const card = pool.find((c) => c.id === lessonId);
	const sid = card?.seriesId ?? '';
	if (!card || sid === '' || sid.startsWith('ai_generated_')) return null;
	const items = episodesOf(card, pool);
	if (items.length < 2) return null;
	return { kind: 'series', title: card.seriesTitle || fallbackTitle, titleIsKey: !card.seriesTitle, items, hrefOf: (id) => lessonHref(id, null) };
}

async function loadPlaylist(ref: ListRef, lang: string, lessonId: string, fallbackTitle: string): Promise<ListContext | null> {
	const target = resolvePlaylistTarget(ref.type, ref.kind ?? null);
	const ids = ref.ids ?? [];
	let title = fallbackTitle;
	let titleIsKey = true;
	let cards: LessonCard[];
	if (target.kind === 'section') {
		const section: Section = target.section;
		const got = await loadSectionUntil(ref.lang || lang, section, (c) => {
			if (ids.length > 0) return ids.every((id) => c.some((x) => x.id === id));
			const at = c.findIndex((x) => x.id === lessonId);
			return at >= 0 && at < c.length - 1;
		});
		cards = got.cards;
		title = SECTION_TITLES[section];
	} else {
		await session.whenResolved();
		const uid = session.user?.uid;
		if (!uid) return null;
		const pl = await loadOwnPlaylist(uid, target.id, ref.lang || lang);
		if (!pl) return null;
		cards = pl.cards;
		title = pl.name || fallbackTitle;
		titleIsKey = !pl.name;
	}
	const items = ids.length > 0 ? ids.map((id) => cards.find((c) => c.id === id)).filter((c): c is LessonCard => c !== undefined) : cards;
	if (items.length === 0) return null;
	return { kind: 'playlist', title, titleIsKey, items, hrefOf: (id) => lessonHref(id, ref) };
}

/** English keys of the section names; the panel translates them. */
export const SECTION_TITLES: Record<Section, string> = { guided: 'Guided courses', audio: 'Podcasts and audio', stories: 'Stories', native: 'Native videos', other: 'More lessons' };
