import { describe, expect, it } from 'vitest';
import { MAX_UNITS, UNITS_PER_PAGE, UNIT_SIZE, pageFile, pageUrl, pairName, parseTsvLine, toTatoebaCode, unitOf, unitQuestions, type PairRow } from '../../src/lib/domain/tatoeba';

describe('tatoeba units', () => {
	it('pair file names are the two Tatoeba codes, alphabetical, whatever the order', () => {
		expect(pairName('en', 'fr')).toBe('eng_fra');
		expect(pairName('fr', 'en')).toBe('eng_fra');
		expect(pairName('es', 'ar')).toBe('arb_spa');
		expect(toTatoebaCode('FR')).toBe('fra');
		expect(toTatoebaCode('pt-BR')).toBe('por');
		expect(toTatoebaCode('xx')).toBe('xx');
	});
	it('level ids and pages: unit N is line block N-1; ten units per page file', () => {
		expect(unitOf('tatoeba_1')).toBe(1);
		expect(unitOf('tatoeba_0')).toBe(1);
		expect(unitOf('tatoeba_25')).toBe(25);
		expect(unitOf('tatoeba_x')).toBeNull();
		expect(unitOf('a1_u1')).toBeNull();
		expect([1, 10, 11, 40].map(pageFile)).toEqual(['p0.json', 'p0.json', 'p1.json', 'p3.json']);
		expect(pageUrl('es', 'fr', 11)).toBe('/tatoeba/fra_spa/p1.json');
		expect(MAX_UNITS / UNITS_PER_PAGE).toBe(4);
	});
	it('TSV lines need six columns', () => {
		expect(parseTsvLine('1\ta\teng\t2\tb\tspa')).toEqual({ id1: '1', text1: 'a', lang1: 'eng', id2: '2', text2: 'b', lang2: 'spa' });
		expect(parseTsvLine('1\ta\teng')).toBeNull();
	});
	it('questions: 20 lines per unit, the target sentence is the one in the target language, audio from the target sentence id', () => {
		const rows: PairRow[] = Array.from({ length: 200 }, (_, i) => (i % 2 ? [`n${i}`, `native ${i}`, 'eng', `t${i}`, `cible ${i}`, 'fra'] : [`t${i}`, `cible ${i}`, 'fra', `n${i}`, `native ${i}`, 'eng']));
		const q = unitQuestions(rows, 2, 'en', 'fr');
		expect(q).toHaveLength(UNIT_SIZE);
		expect(q[0]).toEqual({ id: 't20', type: 'target_to_native', targetSentence: 'cible 20', nativeSentence: 'native 20', audioUrl: 'https://audio.tatoeba.org/sentences/fra/t20.mp3' });
		expect(q[1]).toMatchObject({ id: 't21', targetSentence: 'cible 21', nativeSentence: 'native 21' }); // the file lists the other language first here
		expect(unitQuestions(rows, 11, 'en', 'fr')).toHaveLength(UNIT_SIZE); // unit 11 is the first unit of page 1: rows 0..19 of that page
		expect(unitQuestions(rows.slice(0, 5), 1, 'en', 'fr')).toHaveLength(5);
	});
});
