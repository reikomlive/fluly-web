import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cardSources, combinedTranslations, combineTranslations, dictionaryDefinition, rootTranslation } from '../../src/lib/features/vocab/translate';

const dir = new URL('./fixtures/', import.meta.url);
const input = JSON.parse(readFileSync(new URL('card-golden.input.json', dir), 'utf8'));
const golden = JSON.parse(readFileSync(new URL('card-golden.json', dir), 'utf8'));

describe('word card sources match the real Dart TranslationManager', () => {
	it(`merged list, ${input.cases.length} cases`, async () => {
		for (const [i, c] of input.cases.entries()) {
			const got = await combinedTranslations(c.text, c.google, c.isPhrase, {
				myMemory: async () => c.myMemory,
				libre: async () => c.libre,
				dictionary: async () => c.dictionary
			});
			expect({ i, got }).toEqual({ i, got: golden.combined[i] });
		}
	});
	it(`root translation, ${input.roots.length} cases`, async () => {
		for (const [i, r] of input.roots.entries()) {
			const got = await rootTranslation(r.baseForm, r.originalText, { myMemory: async () => r.myMemory, libre: async () => null, dictionary: async () => r.dictionary });
			expect({ i, got }).toEqual({ i, got: golden.roots[i] });
		}
	});
	it('a failing source is skipped', async () => {
		const out = await combinedTranslations('house', 'casa', false, { myMemory: async () => { throw new Error('x'); }, libre: async () => null, dictionary: async () => null });
		expect(out).toBe('- casa');
		expect(combineTranslations({ text: 'a', google: '', myMemory: null, libre: null, dictionary: null, isPhrase: false })).toBe('Translation not found.');
	});
});

describe('dictionary_api_free and the sources of a language pair', () => {
	const ok = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
	it('first definition of the first meaning, from the English endpoint', async () => {
		let url = '';
		const f = (async (u: string) => ((url = u), new Response(JSON.stringify([{ meanings: [{ definitions: [{ definition: 'A building.' }, { definition: 'x' }] }] }])))) as unknown as typeof fetch;
		expect(await dictionaryDefinition(' House ', f)).toBe('A building.');
		expect(url).toBe('https://api.dictionaryapi.dev/api/v2/entries/en/house');
		expect(await dictionaryDefinition('zzz', ok({ title: 'No Definitions Found' }, 404))).toBeNull();
		expect(await dictionaryDefinition('zzz', ok([{ meanings: [] }]))).toBeNull();
		expect(await dictionaryDefinition('  ', f)).toBeNull();
	});
	it('same-language pairs skip MyMemory and LibreTranslate', async () => {
		const s = cardSources('fr', 'fr', ok({}));
		expect(await s.myMemory('chat')).toBeNull();
		expect(await s.libre('chat')).toBeNull();
	});
});
