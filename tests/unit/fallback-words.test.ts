import { describe, expect, it } from 'vitest';
import { analyzeDifficulty, builtinWords, extractWords, interleave, isAppropriateForLevel, lessonTokens } from '../../src/lib/domain/fallback-words';
import { pickWords, vocabularyWords } from '../../src/lib/domain/games';
import { duelLessonWords, squashFallbackWords, translateWords, type Sources } from '../../src/lib/features/games/fallback-words';

const v = (word: string, translation = 't', language = 'fr') => ({ word, translation, language });
const keep = <T>(a: T[]) => a;
const card = (id: string, difficulty: string) => ({ id, difficulty }) as never;
const fakeTr = async (t: string) => `${t}-en`;
const src = (o: Partial<Sources> & { lessons?: Array<Record<string, unknown>> } = {}): Sources => ({
	backend: { listOwnLessons: async () => (o.lessons ?? []).map((d, i) => ({ id: `l${i}`, data: d })) },
	pool: o.pool ?? (async () => []),
	words: o.words ?? (async () => null),
	translate: o.translate ?? fakeTr
});

describe('built-in words', () => {
	it('are the Flutter lists, with the default for any other language', () => {
		expect(builtinWords('fr')).toEqual([{ word: 'Maintenant', translation: 'Now' }, { word: 'Toujours', translation: 'Always' }, { word: 'Maison', translation: 'House' }]);
		expect(builtinWords('DE')[2]).toEqual({ word: 'Glück', translation: 'Luck' });
		expect(builtinWords('ja')).toEqual([{ word: 'Learn', translation: 'Apprendre' }, { word: 'Success', translation: 'Succès' }, { word: 'Game', translation: 'Jeu' }]);
	});
});

describe('lesson tokens', () => {
	it('keep words over 3 characters that are not stop words or already known, once each', () => {
		const t = lessonTokens('Le chat mange la souris, la SOURIS est petite. Le chat dort 1234 ...', 'fr', new Set(['petite']));
		expect(t).toEqual(['chat', 'mange', 'souris', 'dort', '1234']);
	});
});

describe('level analysis', () => {
	it('reads CEFR text, named levels, else B1; one level either way is appropriate', () => {
		expect(analyzeDifficulty('a2 basics')).toBe('A2');
		expect(analyzeDifficulty('beginner')).toBe('A1');
		expect(analyzeDifficulty('something')).toBe('B1');
		expect(isAppropriateForLevel('beginner', 'a1')).toBe(true);
		expect(isAppropriateForLevel('B2', 'A1')).toBe(false);
		expect(isAppropriateForLevel('B1', 'A2')).toBe(true);
		expect(isAppropriateForLevel('B2', 'unknown')).toBe(true);
	});
	it('extractWords drops short tokens and numbers and repeats', () => {
		expect(extractWords('Il a vu « la maison », la maison 2024 !')).toEqual(['maison']);
	});
	it('interleave takes turns, skips repeats and stops at the cap', () => {
		expect(interleave([['a', 'b', 'c'], ['B', 'd']], 10)).toEqual(['a', 'B', 'd', 'c']);
		expect(interleave([['a', 'b', 'c'], ['x', 'y']], 3)).toEqual(['a', 'x', 'b']);
	});
});

describe('duel words: vocabulary, then lesson words, then the built-in list', () => {
	it('vocabulary words keep their order ahead of lesson words and the pool is capped at 10', () => {
		const vocab = [v('a'), v('b')];
		const lesson = Array.from({ length: 12 }, (_, i) => ({ word: `l${i}`, translation: 'x' }));
		const picked = pickWords(vocab, 'fr', keep, lesson);
		expect(picked.map((w) => w.word)).toEqual(['a', 'b', ...lesson.slice(0, 8).map((w) => w.word)]);
	});
	it('a repeated word counts once; untranslated vocabulary is not used', () => {
		expect(vocabularyWords([v('a'), v('A'), v('b', '...'), v('c', ' ')], 'fr').map((w) => w.word)).toEqual(['a']);
	});
	it('lesson words only when the vocabulary is short; the built-in list only when under 2 words', () => {
		expect(pickWords([], 'fr', keep, [{ word: 'x', translation: 'y' }, { word: 'z', translation: 'w' }]).map((w) => w.word)).toEqual(['x', 'z']);
		expect(pickWords([], 'es', keep, [{ word: 'x', translation: 'y' }]).map((w) => w.word)).toEqual(['x', 'Tiempo', 'Verdad', 'Gente']);
		expect(pickWords([], 'es', keep, []).map((w) => w.word)).toEqual(['Tiempo', 'Verdad', 'Gente']);
	});
	it('duelLessonWords: own lessons and catalog lessons of the level, translated to English, excluding known words', async () => {
		const s = src({
			lessons: [{ userId: 'u', language: 'fr', content: 'La maison bleue est grande', title: 't' }],
			pool: async () => [card('c1', 'beginner'), card('c2', 'advanced')],
			words: async (_l, id) => (id === 'c1' ? ['chien', 'maison', 'le'] : ['jamais'])
		});
		const got = await duelLessonWords(s, 'u', 'fr', 'beginner', new Set(['maison']), 10);
		expect(got.map((w) => w.word).sort()).toEqual(['bleue', 'chien', 'grande']);
		expect(got.every((w) => w.translation === `${w.word}-en`)).toBe(true);
	});
	it('duelLessonWords: a failing translator or backend gives nothing, and nothing is asked when none is needed', async () => {
		const bad = src({ translate: async () => null, lessons: [{ userId: 'u', language: 'fr', content: 'maison bleue' }] });
		expect(await duelLessonWords(bad, 'u', 'fr', 'beginner', new Set(), 5)).toEqual([]);
		expect(await duelLessonWords(src(), 'u', 'fr', 'beginner', new Set(), 0)).toEqual([]);
		const down = { ...src(), backend: { listOwnLessons: async () => { throw new Error('x'); } } } as Sources;
		expect(await duelLessonWords(down, 'u', 'fr', 'beginner', new Set(), 5)).toEqual([]);
	});
});

describe('squash fallback words', () => {
	it('level-appropriate lessons, capped at 60, translated to the native language', async () => {
		const many = Array.from({ length: 100 }, (_, i) => `mot${i}`);
		const s = src({ pool: async () => [card('a', 'beginner'), card('b', 'advanced')], words: async () => many });
		const got = await squashFallbackWords(s, 'u', 'fr', 'es', 'a1');
		expect(got).toHaveLength(60);
		expect(got[0]).toMatchObject({ text: 'mot0', translation: 'mot0-en', languageCode: 'fr', id: 'lesson_mot0' });
	});
	it('my own lessons come first and are filtered by level', async () => {
		const s = src({ lessons: [{ userId: 'u', language: 'fr', difficulty: 'B2', content: 'avion' }, { userId: 'u', language: 'fr', difficulty: 'A1', content: 'maison' }] });
		expect((await squashFallbackWords(s, 'u', 'fr', 'en', 'A1')).map((w) => w.text)).toEqual(['maison']);
	});
	it('falls back to the built-in list when nothing translates', async () => {
		const got = await squashFallbackWords(src({ translate: async () => null }), 'u', 'fr', 'en', 'A1');
		expect(got.map((w) => w.text)).toEqual(['Maintenant', 'Toujours', 'Maison']);
	});
	it('translateWords keeps the order and drops failures', async () => {
		const r = await translateWords(['a', 'b', 'c'], 'fr', 'en', async (t) => (t === 'b' ? null : `${t}!`), 2);
		expect(r).toEqual([{ word: 'a', translation: 'a!' }, { word: 'c', translation: 'c!' }]);
	});
});
