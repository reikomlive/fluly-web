// Build-time catalog: the same lesson set and "first id wins" rule as
// apps/fluly/tool/stage_web_offline.py `stage_lesson_index`, but the output is parsed Lesson JSON
// (one file per id) instead of pointers. Used by scripts/build-catalog.ts and the tests.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { mapCatalogLesson, type Lesson } from '../../src/lib/domain/lesson';
import { lessonWordIds } from '../../src/lib/domain/known-words';
import { smartChunks } from '../../src/lib/domain/lesson';
import { SECTIONS, isTextCard, metaTextOf, sectionOf, toCard, toRec, type CardManifest, type LessonCard, type Section } from '../../src/lib/domain/card';
import { facetsOfCard } from '../../src/lib/domain/facets';
import { lessonTier } from '../../src/lib/domain/recommendation';
import { catalogFileName } from '../../src/lib/catalog-path';
import { seriesEpisodes } from '../../src/lib/domain/series';
import { foldSnapshot, readSnapshot, type FoldResult } from './firestore-fold';

/** Mirrors the `catalogs` tuple in stage_web_offline.py (pattern, stem prefix, owner). */
const CATALOGS: ReadonlyArray<readonly [dir: string, filePrefix: string, stemPrefix: string, owner: string]> = [
	['course_videos', '', '', 'system_course'],
	['guided_courses', 'lessons_', 'lessons_', 'system'],
	['native_videos', 'trending_', 'trending_', 'system_native'],
	['audio_library', 'podcasts_', 'podcasts_', 'system_podcast'],
	['beginner_books', 'beginner_', 'beginner_', 'system_beginner']
];

/** [asset path relative to build/web/assets, language, owner] exactly as in web-lesson-index.json. */
export type IndexRecord = [string, string, string];

export interface BuiltCatalog {
	ids: string[];
	/** Same shape as web-lesson-index.json. */
	index: Record<string, IndexRecord>;
}

function sorted(names: string[]): string[] {
	// Python sorted() on same-directory paths: plain code point order of file names.
	return names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function listFiles(dir: string, match: (name: string) => boolean): string[] {
	if (!existsSync(dir)) return [];
	return sorted(readdirSync(dir).filter(match));
}

export function buildCatalog(opts: { assetsDir: string; storybooksDir: string; outDir: string | null; cardsDir?: string | null; seriesDir?: string | null; snapshotDir?: string | null }): BuiltCatalog {
	const index: Record<string, IndexRecord> = {};
	const lessons = new Map<string, Lesson>();
	const owners = new Map<string, string>();

	const record = (items: unknown, path: string, language: string, owner: string) => {
		if (!Array.isArray(items)) return;
		for (const item of items) {
			const id = typeof item === 'object' && item !== null && !Array.isArray(item) ? (item as { id?: unknown }).id : undefined;
			if (typeof id !== 'string' || id === '') continue;
			if (id in index) continue; // setdefault: first id wins
			index[id] = [path, language, owner];
			const lesson = mapCatalogLesson(item, language, owner);
			if (lesson) {
				lessons.set(id, lesson);
				owners.set(id, owner);
			}
		}
	};

	for (const [dir, filePrefix, stemPrefix, owner] of CATALOGS) {
		const folder = join(opts.assetsDir, dir);
		for (const name of listFiles(folder, (n) => n.startsWith(filePrefix) && n.endsWith('.json'))) {
			const stem = name.slice(0, -'.json'.length);
			const language = stem.startsWith(stemPrefix) ? stem.slice(stemPrefix.length) : stem;
			record(JSON.parse(readFileSync(join(folder, name), 'utf8')), `assets/${dir}/${name}`, language, owner);
		}
	}

	for (const name of listFiles(opts.storybooksDir, (n) => n.startsWith('storybooks_') && n.endsWith('.json.gz'))) {
		const language = name.slice('storybooks_'.length, -'.json.gz'.length);
		const json = JSON.parse(gunzipSync(readFileSync(join(opts.storybooksDir, name))).toString('utf8'));
		record(json, `storybooks/${name}`, language, 'system_storybooks');
	}

	// The Firestore lessons (data/firestore-lessons, npm run sync-firestore-lessons): cards, series and word counts only. They are not in
	// `index`, so they get no prerendered page, lesson file, copy file or sitemap entry: the lesson page reads them from Firestore.
	const fold = foldSnapshot(readSnapshot(opts.snapshotDir), lessons);

	if (opts.outDir) {
		rmSync(opts.outDir, { recursive: true, force: true });
		mkdirSync(join(opts.outDir, 'lessons'), { recursive: true });
		for (const [id, lesson] of lessons) {
			writeFileSync(join(opts.outDir, 'lessons', catalogFileName(id)), JSON.stringify(lesson));
		}
		writeFileSync(join(opts.outDir, 'index.json'), JSON.stringify({ ids: Object.keys(index) }));
		writeFileSync(join(opts.outDir, 'web-lesson-index.json'), JSON.stringify(index));
	}
	if (opts.cardsDir) emitCards(opts.cardsDir, lessons, owners, fold);
	if (opts.seriesDir) emitSeries(opts.seriesDir, lessons, owners, fold);
	return { ids: Object.keys(index), index };
}


/**
 * One file per series with two or more episodes: <lang>/<encoded seriesId>.json, the episode cards (the card shape the reader's playlist
 * panel uses) ordered by seriesIndex. The "For you" pool holds only a sample of the cards, so a series is found here, not there.
 */
function emitSeries(dir: string, lessons: Map<string, Lesson>, owners: Map<string, string>, fold: FoldResult): void {
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	const byKey = new Map<string, LessonCard[]>();
	for (const [id, lesson] of lessons) {
		const sid = lesson.seriesId ?? '';
		if (sid === '' || sid.startsWith('ai_generated_')) continue;
		const key = `${encodeURIComponent(lesson.language.toLowerCase())}/${catalogFileName(sid)}`;
		if (!byKey.has(key)) byKey.set(key, []);
		byKey.get(key)!.push(toCard(lesson, owners.get(id) ?? '', false));
	}
	// Firestore episodes join the bundled ones of the same series (fetchLessonsBySeries asks Firestore first, then the bundled lessons).
	for (const { lesson, owner, preview } of fold.remote.values()) {
		const sid = lesson.seriesId ?? '';
		if (sid === '' || sid.startsWith('ai_generated_') || owner === 'system_generated') continue;
		const key = `${encodeURIComponent(lesson.language.toLowerCase())}/${catalogFileName(sid)}`;
		if (!byKey.has(key)) byKey.set(key, []);
		byKey.get(key)!.push(toCard(lesson, owner, false, preview));
	}
	for (const [path, episodes] of fold.generatedSeries) {
		const [lang, sid] = [path.slice(0, path.indexOf('/')), path.slice(path.indexOf('/') + 1)];
		byKey.set(`${encodeURIComponent(lang)}/${catalogFileName(sid)}`, episodes.map((l) => toCard(l, 'system_generated', false, fold.previews.get(l.id))));
	}
	for (const [key, cards] of byKey) {
		if (cards.length < 2) continue;
		mkdirSync(join(dir, key.slice(0, key.indexOf('/'))), { recursive: true });
		writeFileSync(join(dir, key), JSON.stringify(seriesEpisodes(cards)));
	}
}

export const CARD_PAGE_SIZE = 50;
/** Cards on the first-render row of each home section. */
export const HEAD_SIZE = 12;
const TOKEN_SPLITTER = /[^a-zA-ZÀ-ÿ\u0100-\u024F\u0370-\u052F\u0600-\u06FF']+/;
/** [token count, "word count word count ..."]: Flutter's tokens (lower case, split on the same characters, longer than one). */
export function wordFrequencies(lesson: Lesson): [number, string] {
	const text = lesson.content.trim() !== '' ? lesson.content : smartChunks(lesson).join(' ');
	const counts = new Map<string, number>();
	let total = 0;
	for (const w of text.toLowerCase().split(TOKEN_SPLITTER)) {
		if (w.length <= 1) continue;
		total++;
		counts.set(w, (counts.get(w) ?? 0) + 1);
	}
	// Every distinct word: the engine ranks with the whole text, and the rare words are only ~10% of the file.
	const all = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
	return [total, all.map(([w, n]) => `${w} ${n}`).join(' ')];
}

/** The word total of the text (the same token count as all-words.json) on a text card; no total, no field. */
function withWords(card: LessonCard, freq: [number, string] | undefined): LessonCard {
	return freq && freq[0] > 0 && isTextCard(card, true) ? { ...card, words: freq[0] } : card;
}

/** "For you" candidate pool per language. */
export const POOL_SIZE = 160;

const time = (c: LessonCard) => (c.createdAt ? Date.parse(c.createdAt) || 0 : 0);
const newestFirst = (a: LessonCard, b: LessonCard) => time(b) - time(a) || (a.id < b.id ? -1 : 1);

/**
 * Cards for the browser, split so no screen downloads more than it shows:
 *   <lang>/manifest.json                counts and page totals per section
 *   <lang>/<section>/<n>.json           pages of 50 cards (library, "Load more"), newest first
 *   <lang>/<section>/head.json          first 12 cards (home rows)
 *   <lang>/genre/<key>/, course/<type>/ the same head and pages for the Home's genre and course rows (manifest.facets)
 *   <lang>/all.json                     every card of the language, newest first, with metaText (search, filters, recommendation candidates; loaded on demand)
 *   <lang>/pool.json                    160 candidates spread over the levels (recommender), with metaText
 *   <lang>/all-words.json               every lesson's word counts, for the recommender's vocabulary coverage (fetched when it applies)
 *   <lang>/words/<id>.json              every distinct word of the lesson as reader clean ids, for the card's "% known" bar;
 *                                       fetched by a card only when it is on screen for a signed-in learner
 */
function emitCards(dir: string, lessons: Map<string, Lesson>, owners: Map<string, string>, fold: FoldResult): void {
	const byLanguage = new Map<string, Array<{ card: LessonCard; lesson: Lesson; freq?: [number, string] }>>();
	for (const [id, lesson] of lessons) {
		const lang = lesson.language.toLowerCase();
		if (!byLanguage.has(lang)) byLanguage.set(lang, []);
		const freq = wordFrequencies(lesson);
		byLanguage.get(lang)!.push({ card: withWords(toCard(lesson, owners.get(id) ?? '', false), freq), lesson, freq });
	}
	for (const { lesson, owner, freq, preview } of fold.remote.values()) {
		const lang = lesson.language.toLowerCase();
		if (!byLanguage.has(lang)) byLanguage.set(lang, []);
		byLanguage.get(lang)!.push({ card: withWords(toCard(lesson, owner, false, preview), freq), lesson, freq });
	}
	const remoteIds = new Set(fold.remote.keys());
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	const languages: Array<[string, number]> = [];
	for (const [lang, entries] of byLanguage) {
		const base = join(dir, encodeURIComponent(lang));
		const cards = entries.map((e) => e.card).sort(newestFirst);
		const manifest: CardManifest = { language: lang, total: cards.length, pageSize: CARD_PAGE_SIZE, sections: {} };
		for (const section of SECTIONS) {
			const inSection = cards.filter((c) => sectionOf(c) === section);
			if (inSection.length === 0) continue;
			const pages = Math.ceil(inSection.length / CARD_PAGE_SIZE);
			manifest.sections[section as Section] = { count: inSection.length, pages };
			mkdirSync(join(base, section), { recursive: true });
			writeFileSync(join(base, section, 'head.json'), JSON.stringify(inSection.slice(0, HEAD_SIZE)));
			for (let p = 0; p < pages; p++) {
				writeFileSync(join(base, section, `${p + 1}.json`), JSON.stringify(inSection.slice(p * CARD_PAGE_SIZE, (p + 1) * CARD_PAGE_SIZE)));
			}
		}
		const facets = new Map<string, LessonCard[]>();
		for (const c of cards) for (const f of facetsOfCard(c)) facets.set(f, [...(facets.get(f) ?? []), c]);
		for (const [facet, list] of [...facets].sort(([a], [b]) => (a < b ? -1 : 1))) {
			const pages = Math.ceil(list.length / CARD_PAGE_SIZE);
			(manifest.facets ??= {})[facet] = { count: list.length, pages };
			mkdirSync(join(base, facet), { recursive: true });
			writeFileSync(join(base, facet, 'head.json'), JSON.stringify(list.slice(0, HEAD_SIZE)));
			for (let p = 0; p < pages; p++) writeFileSync(join(base, facet, `${p + 1}.json`), JSON.stringify(list.slice(p * CARD_PAGE_SIZE, (p + 1) * CARD_PAGE_SIZE)));
		}
		// Pool: round-robin over difficulty tiers (newest first within a tier) so every level has candidates.
		const lessonOf = new Map(entries.map((e) => [e.card.id, e.lesson]));
		const freqOf = new Map(entries.filter((e) => e.freq).map((e) => [e.card.id, e.freq!]));
		// all.json and the pool carry the recommender's metadata text; the pages do not (they would grow by about half).
		const full = cards.map((c) => ({ ...c, metaText: metaTextOf(lessonOf.get(c.id)!.metadata) }));
		const tiers = new Map<number, LessonCard[]>();
		for (const c of full) {
			const t = lessonTier(toRec(c)) ?? -1;
			if (!tiers.has(t)) tiers.set(t, []);
			tiers.get(t)!.push(c);
		}
		const lists = [...tiers.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l);
		const pool: LessonCard[] = [];
		for (let i = 0; pool.length < POOL_SIZE && lists.some((l) => i < l.length); i++) {
			for (const l of lists) if (i < l.length && pool.length < POOL_SIZE) pool.push(l[i]);
		}
		writeFileSync(join(base, 'pool.json'), JSON.stringify(pool));
		// Every card of the language, newest first (the order of the section pages): search, filters, resume lookups and recommendation candidates.
		writeFileSync(join(base, 'all.json'), JSON.stringify(full));
		// Word frequencies of every lesson, for the recommender's vocabulary coverage (RecommendationEngine._getTokens reads the whole
		// text). Fetched only for learners with enough saved words for that term to count, so the first render does not grow.
		const allWords: Record<string, [number, string]> = {};
		for (const c of cards) {
			const freq = freqOf.get(c.id) ?? null;
			if (freq) allWords[c.id] = freq;
		}
		writeFileSync(join(base, 'all-words.json'), JSON.stringify(allWords));
		mkdirSync(join(base, 'words'), { recursive: true });
		for (const { card, lesson } of entries) {
			if (remoteIds.has(card.id)) continue; // the word list needs the text, which a Firestore lesson does not carry here
			writeFileSync(join(base, 'words', catalogFileName(card.id)), JSON.stringify(lessonWordIds(smartChunks(lesson).join(' '), lesson.language).join(' ')));
		}
		writeFileSync(join(base, 'manifest.json'), JSON.stringify(manifest));
		languages.push([lang, cards.length]);
	}
	writeFileSync(join(dir, '_languages.json'), JSON.stringify(languages.sort((a, b) => b[1] - a[1])));
}
