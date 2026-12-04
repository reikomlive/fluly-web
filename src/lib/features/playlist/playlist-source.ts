// Where a playlist's lessons come from: a catalog section (paged) or one of the signed-in person's playlists. Shared by the /playlist page and the
// reader's playlist panel, so both list the same lessons in the same order.
import { sectionOf, toCard, type LessonCard, type Section } from '$lib/domain/card';
import { getLangCode } from '$lib/domain/language';
import { parseLesson } from '$lib/domain/lesson';
import { orderByStoredIds } from '$lib/domain/playlist';
import { getBackend } from '$lib/firebase/backend';
import { loadAll, loadManifest, loadPage } from '../home/catalog-client';

const MAX_CATALOG_PAGES = 30;

/** Catalog lessons that were added to a playlist (Downloads, "add to playlist"): looked up in the playlist's language, section by section, until every id is found or the pages run out. */
async function findInCatalog(lang: string, wanted: Set<string>): Promise<LessonCard[]> {
	const found: LessonCard[] = [];
	// Every card of the language is one small file: no paging through the sections.
	const everything = await loadAll(getLangCode(lang));
	if (everything.length > 0) {
		for (const c of everything) if (wanted.delete(c.id)) found.push(c);
		return found;
	}
	const manifest = await loadManifest(getLangCode(lang));
	if (!manifest) return found;
	let fetched = 0;
	for (const sec of ['guided', 'audio', 'stories', 'native', 'other'] as Section[]) {
		for (let p = 1; p <= (manifest.sections[sec]?.pages ?? 0) && wanted.size > 0 && fetched < MAX_CATALOG_PAGES; p++) {
			fetched++;
			for (const c of await loadPage(getLangCode(lang), sec, p)) {
				if (wanted.delete(c.id)) found.push(c);
			}
		}
	}
	return found;
}

export interface LoadedPlaylist {
	name: string;
	lessonIds: string[];
	cards: LessonCard[];
}

/** users/{uid}/playlists/{id} with its lessons in stored order; null when the playlist does not exist. Ids that cannot be loaded are skipped (as in Flutter). */
export async function loadOwnPlaylist(uid: string, id: string, fallbackLang: string): Promise<LoadedPlaylist | null> {
	const backend = await getBackend();
	const pl = await backend.getPlaylist(uid, id);
	if (!pl) return null;
	const own: LessonCard[] = [];
	// Flutter fetches in chunks of 10 from the device cache and users/{uid}/lessons.
	for (let i = 0; i < pl.lessonIds.length; i += 10) {
		const chunk = pl.lessonIds.slice(i, i + 10);
		const found = await Promise.all(
			chunk.map(async (lessonId) => {
				const raw = await backend.getOwnLesson(uid, lessonId).catch(() => null);
				return raw ? toCard(parseLesson(raw, lessonId), uid) : null;
			})
		);
		own.push(...found.filter((c): c is LessonCard => c !== null));
	}
	const missing = new Set(pl.lessonIds.filter((lessonId) => !own.some((c) => c.id === lessonId)));
	const fromCatalog = missing.size > 0 ? await findInCatalog(pl.language || fallbackLang, missing) : [];
	return { name: pl.name, lessonIds: pl.lessonIds, cards: orderByStoredIds(pl.lessonIds, [...own, ...fromCatalog]) };
}

/** Catalog section pages from the first until `until` says enough (or the pages run out); the section's page count comes with them. */
export async function loadSectionUntil(lang: string, section: Section, until: (cards: LessonCard[]) => boolean): Promise<{ cards: LessonCard[]; pages: number }> {
	const manifest = await loadManifest(lang);
	const pages = manifest?.sections[section]?.pages ?? 0;
	let cards: LessonCard[] = [];
	for (let p = 1; p <= pages && p <= MAX_CATALOG_PAGES; p++) {
		cards = [...cards, ...(await loadPage(lang, section, p))];
		if (until(cards)) break;
	}
	return { cards, pages };
}

/**
 * The lessons of a catalog section in section order (newest first), complete: all.json filtered to the section, so the count and the
 * position in the reader's panel are the real ones. With `ids` the lessons with those ids from any section (a saved selection).
 * When all.json is missing the section's pages are read until the wanted lessons are in (the earlier behaviour).
 */
export async function loadSectionCards(lang: string, section: Section, ids: readonly string[] = []): Promise<LessonCard[]> {
	const everything = await loadAll(lang);
	if (everything.length > 0) {
		if (ids.length > 0) {
			const wanted = new Set(ids);
			return everything.filter((c) => wanted.has(c.id));
		}
		return everything.filter((c) => sectionOf(c) === section);
	}
	return (await loadSectionUntil(lang, section, (c) => ids.length > 0 && ids.every((id) => c.some((x) => x.id === id)))).cards;
}
