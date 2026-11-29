import { describe, expect, it } from 'vitest';
import { LEMMA_LANGUAGES, groupByLemma, lemmaFile, lemmaOf, parseDictionary, parseGrouped } from '../../src/lib/domain/lemma';
import { loadLemmas, lemmaFor } from '../../src/lib/features/vocab/lemmatizer';

const raw = 'run\truns\nrun\tRunning\n\nbe\twas\nbe\twere\nbad\n\tx\nrun\twas\n';

describe('lemma data (LocalLemmatizer)', () => {
	it('parses lemma<TAB>token lines: lowercased tokens, trimmed, last line wins, short lines skipped', () => {
		const m = parseDictionary(raw);
		expect(m.get('running')).toBe('run');
		expect(m.get('was')).toBe('run');
		expect(m.has('bad')).toBe(false);
		expect(m.get('x')).toBe('');
	});
	it('the grouped build file reads back to the same map', () => {
		const m = parseDictionary(raw);
		expect(parseGrouped(groupByLemma(m))).toEqual(m);
	});
	it('getLemma: lowercases and trims, unknown words and missing dictionaries stay as they are', () => {
		const m = parseDictionary(raw);
		expect(lemmaOf(m, '  RUNS ')).toBe('run');
		expect(lemmaOf(m, 'Zebra')).toBe('Zebra');
		expect(lemmaOf(null, 'Zebra')).toBe('Zebra');
		expect(lemmaOf(new Map(), 'Zebra')).toBe('Zebra');
	});
	it('only the 24 languages with a dictionary have a file', () => {
		expect(LEMMA_LANGUAGES).toHaveLength(24);
		expect(lemmaFile('French')).toBe('/lemmas/fr.txt');
		expect(lemmaFile('Portuguese')).toBe('/lemmas/pt.txt');
		expect(lemmaFile('Japanese')).toBeNull();
	});
	it('loads a language once on demand and falls back to the word when the file is missing', async () => {
		let calls = 0;
		const f = (async () => (calls++, new Response('manger\tmange\tmangeons\n'))) as typeof fetch;
		expect((await loadLemmas('fr', f))?.get('mange')).toBe('manger');
		await loadLemmas('French', f);
		expect(calls).toBe(1);
		expect(await loadLemmas('ja', f)).toBeNull();
		const bad = (async () => new Response('', { status: 404 })) as typeof fetch;
		expect(await loadLemmas('de', bad)).toBeNull();
		expect(await lemmaFor('ja', 'した')).toBe('した');
	});
});
