import { describe, expect, it } from 'vitest';
import { BANDS, bandLimit, bucketRow, bucketsFull, buildPlaylists, classifySentence, emptyBuckets, isTatoebaCard, parseTatoebaId, playlistFileUrl, type KeptPair } from '../../src/lib/domain/tatoeba-playlists';
import type { PairRow } from '../../src/lib/domain/tatoeba';

const row = (id: number, native: string, target: string, targetSecond = true): PairRow =>
	targetSecond ? [`n${id}`, native, 'eng', `t${id}`, target, 'spa'] : [`t${id}`, target, 'spa', `n${id}`, native, 'eng'];
const pairs = (n: number, prefix = 'frase'): KeptPair[] => Array.from({ length: n }, (_, i) => [`${prefix} ${i + 1}`, `sentence ${i + 1}`]);

describe('Tatoeba sentence difficulty (TatoebaSentenceDifficulty.classify)', () => {
	it('short and plain is beginner, a longer sentence intermediate, a long one with long words advanced', () => {
		expect(classifySentence('Hola.', 'es')).toBe('beginner');
		expect(classifySentence('Tengo que irme a dormir.', 'es')).toBe('beginner');
		expect(classifySentence('Primero, voy a hacer un esquema de mi nuevo sitio de internet.', 'es')).toBe('intermediate');
		expect(classifySentence('Cualquier universo lo suficientemente simple como para ser comprendido es demasiado simple para producir una mente capaz de comprenderlo.', 'es')).toBe('advanced');
	});
	it('an empty sentence is beginner; Chinese counts characters, not words', () => {
		expect(classifySentence('   ', 'es')).toBe('beginner');
		expect(classifySentence('我喜欢苹果', 'zh')).toBe('beginner');
		expect(classifySentence('我昨天晚上和朋友们一起去了那家新开的餐厅吃饭，还点了很多好吃的菜。', 'zh')).not.toBe('beginner');
	});
});

describe('bucketing a pair file (TatoebaPlaylistFactory._bucketPair)', () => {
	it('the target is the side whose language is the target, whatever the column order; rows without a second sentence are skipped', () => {
		const b = emptyBuckets();
		expect(bucketRow(row(1, 'Hello.', 'Hola.'), b, 'es')).toBe('beginner');
		expect(bucketRow(row(2, 'Hi!', 'Hola amigo.', false), b, 'es')).toBe('beginner');
		expect(bucketRow(row(3, 'Hello.', '  '), b, 'es')).toBeNull();
		expect(bucketRow(row(4, 'Hello.', 'Hallo.'), b, 'de')).toBeNull(); // neither column is German
		expect(b.beginner).toEqual([['Hola.', 'Hello.'], ['Hola amigo.', 'Hi!']]);
	});
	it('a band keeps at most pageSize * maxParts sentences (180, 140, 96)', () => {
		expect(BANDS.map(bandLimit)).toEqual([180, 140, 96]);
		const b = emptyBuckets();
		for (let i = 0; i < 200; i++) bucketRow(row(i, 'Hi.', `Hola ${i}.`), b, 'es');
		expect(b.beginner).toHaveLength(180);
		expect(bucketsFull(b)).toBe(false);
	});
});

describe('playlists (TatoebaPlaylistFactory._buildPlaylist)', () => {
	const built = buildPlaylists({ beginner: pairs(180), intermediate: pairs(30), advanced: [] }, 'en', 'es');
	it('one playlist per band that kept sentences, beginner first', () => {
		expect(built.map((p) => p.band)).toEqual(['beginner', 'intermediate']);
	});
	it('episodes: 15 sentences per beginner part (14 intermediate), at most 12 parts', () => {
		expect(built[0].episodes).toHaveLength(12);
		expect(built[0].episodes[0].sentences).toHaveLength(15);
		expect(built[1].episodes.map((e) => e.sentences.length)).toEqual([14, 14, 2]);
		expect(buildPlaylists({ beginner: pairs(1) }, 'en', 'es')[0].episodes).toHaveLength(1);
	});
	it('ids, titles, series and fields of the first episode', () => {
		const e = built[0].episodes[0];
		expect(e.id).toBe('tatoeba_es_beginner_part1');
		expect(e.title).toBe('\u{1F1EA}\u{1F1F8} Spanish Beginner – Part 1');
		expect(e.seriesId).toBe('tatoeba_es_beginner');
		expect(e.seriesTitle).toBe('\u{1F1EA}\u{1F1F8} Spanish Beginner Sentences');
		expect(e.seriesIndex).toBe(1);
		expect([e.userId, e.type, e.difficulty, e.genre, e.source, e.isLocal, e.imageUrl, e.progress]).toEqual(['system', 'text', 'beginner', 'sentence_practice', 'tatoeba', true, null, 0]);
		expect(e.content).toBe(pairs(15).map(([t]) => t).join('\n\n'));
		expect(e.metadata).toMatchObject({ nativeLang: 'en', targetLang: 'es', pairCount: 15, difficultyBand: 'beginner' });
		expect((e.metadata.nativeTranslations as string[])[1]).toBe('sentence 2');
		expect(built[1].episodes[2].title).toBe('\u{1F1EA}\u{1F1F8} Spanish Intermediate – Part 3');
	});
	it('ids parse back; the card test needs the id and the genre', () => {
		expect(parseTatoebaId('tatoeba_es_advanced_part8')).toEqual({ target: 'es', band: 'advanced', part: 8 });
		expect(parseTatoebaId('tatoeba_1')).toBeNull();
		expect(isTatoebaCard({ id: 'tatoeba_es_beginner_part1', genre: 'sentence_practice' })).toBe(true);
		expect(isTatoebaCard({ id: 'tatoeba_es_beginner_part1', genre: 'general' })).toBe(false);
	});
	it('the file of a pair is named by the app codes, native first', () => {
		expect(playlistFileUrl('en', 'es')).toBe('/tatoeba/playlists/en_es.json');
		expect(playlistFileUrl('ES', 'en')).toBe('/tatoeba/playlists/es_en.json');
	});
});
