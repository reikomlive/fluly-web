// Where the games get words when the vocabulary has none: the person's own lessons, the catalog lessons of their level
// (static/catalog/cards/<lang>/words/<id>.json keeps the first 300 distinct words of each), translated with the word card's lookup.
import type { LessonCard } from '$lib/domain/card';
import { builtinWords, extractWords, interleave, isAppropriateForLevel, lessonTokens, type WordPair } from '$lib/domain/fallback-words';
import type { DuelWord } from '$lib/domain/games';
import { parseLesson } from '$lib/domain/lesson';
import type { SquashWord } from '$lib/domain/squash';
import type { Backend } from '$lib/firebase/backend';
import { catalogFileName } from '$lib/catalog-path';
import { loadPool } from '../home/catalog-client';
import { translate } from '../vocab/translate';

export type Translate = (text: string, from: string, to: string) => Promise<string | null>;
export interface Sources {
	backend: Pick<Backend, 'listOwnLessons'>;
	pool: (language: string) => Promise<LessonCard[]>;
	/** A catalog lesson's word list (distinct words, lowercase), or null when it is not there. */
	words: (language: string, id: string) => Promise<string[] | null>;
	translate: Translate;
}

const LESSONS_SCANNED = 5;
const CATALOG_LESSONS = 4;

export async function fetchCatalogWords(language: string, id: string, f: typeof fetch = fetch): Promise<string[] | null> {
	try {
		const r = await f(`/catalog/cards/${encodeURIComponent(language.toLowerCase())}/words/${encodeURIComponent(catalogFileName(id))}`);
		if (!r.ok) return null;
		const list = (await r.json()) as unknown;
		return typeof list === 'string' && list !== '' ? list.split(' ') : null;
	} catch {
		return null;
	}
}
export const realSources = (backend: Sources['backend']): Sources => ({ backend, pool: (l) => loadPool(l), words: (l, id) => fetchCatalogWords(l, id), translate: (t, f, to) => translate(t, f, to) });

const shuffled = <T>(a: readonly T[]): T[] => [...a].sort(() => Math.random() - 0.5);

/** The person's lessons of a language, newest first: text, difficulty and sentences. A read error is an empty list. */
async function ownLessons(s: Sources, uid: string, language: string) {
	const docs = await s.backend.listOwnLessons(uid, language).catch(() => []);
	return docs.map((d) => parseLesson(d.data, d.id)).map((l) => ({ text: l.content.trim() !== '' ? l.content : l.sentences.join(' '), sentences: l.sentences, difficulty: l.difficulty }));
}

/** Translate with at most `limit` lookups at a time; the words that could not be translated are dropped, the order is kept. */
export async function translateWords(words: readonly string[], from: string, to: string, tr: Translate, limit = 6): Promise<WordPair[]> {
	const out: Array<WordPair | null> = new Array(words.length).fill(null);
	let next = 0;
	const worker = async () => {
		for (let i = next++; i < words.length; i = next++) {
			const t = await tr(words[i], from, to).catch(() => null);
			if (t && t.trim() !== '') out[i] = { word: words[i], translation: t };
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, words.length) }, worker));
	return out.filter((w): w is WordPair => w !== null);
}

/**
 * Word Duel, source 2: tokens of my last 5 lessons of this language and of catalog lessons of the game's level (the host's `difficultyLevel`),
 * without the words already in the pool, translated to English; at most `needed`.
 */
export async function duelLessonWords(s: Sources, uid: string, language: string, level: string, have: ReadonlySet<string>, needed: number): Promise<DuelWord[]> {
	if (needed <= 0) return [];
	const own = (await ownLessons(s, uid, language)).slice(0, LESSONS_SCANNED).flatMap((l) => lessonTokens(l.text, language, have));
	const cards = shuffled((await s.pool(language).catch(() => [])).filter((c) => c.difficulty === level)).slice(0, CATALOG_LESSONS);
	const lists = (await Promise.all(cards.map((c) => s.words(language, c.id)))).filter((l): l is string[] => !!l).map((l) => l.filter((w) => w.length > 3 && !have.has(w.toLowerCase())));
	const candidates = shuffled(interleave([own, ...lists], needed * 3 + 6));
	return translateWords(candidates.slice(0, needed + 6), language, 'en', s.translate).then((r) => r.slice(0, needed));
}

/**
 * Lingua Squash with an empty vocabulary: up to 60 words from my lessons and the catalog lessons within one level of mine, translated to my
 * native language. The built-in list closes the order when nothing translates.
 */
export async function squashFallbackWords(s: Sources, uid: string, language: string, nativeLanguage: string, userLevel: string, cap = 60): Promise<SquashWord[]> {
	const lang = language.toLowerCase();
	const own = (await ownLessons(s, uid, lang)).filter((l) => isAppropriateForLevel(l.difficulty, userLevel)).map((l) => extractWords(l.sentences.length > 0 ? l.sentences.join(' ') : l.text));
	const cards = shuffled((await s.pool(lang).catch(() => [])).filter((c) => isAppropriateForLevel(c.difficulty, userLevel))).slice(0, CATALOG_LESSONS);
	const lists = (await Promise.all(cards.map((c) => s.words(lang, c.id)))).filter((l): l is string[] => !!l).map((l) => l.filter((w) => w.length > 2 && !/^\d+$/.test(w)));
	const words = interleave([...own, ...lists], cap);
	const pairs = await translateWords(words, lang, nativeLanguage, s.translate);
	const found = pairs.map((p) => ({ id: `lesson_${p.word.toLowerCase()}`, text: p.word, translation: p.translation, languageCode: lang }));
	if (found.length > 0) return found;
	return builtinWords(lang).map((p) => ({ id: `builtin_${p.word.toLowerCase()}`, text: p.word, translation: p.translation, languageCode: lang }));
}
