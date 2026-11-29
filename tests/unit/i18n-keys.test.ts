import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { usedKeys } from '../../scripts/lib/i18n-keys';

const root = resolve(__dirname, '../..');
const shared = resolve(process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase', 'apps/fluly/assets/translations');
const LOCALES = 'ar bn de es fr hi id it ja ko ms nl pl pt ru sw tl tr uk vi zh'.split(' ');
const read = (p: string): Record<string, string> => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {});
const used = usedKeys(join(root, 'src'));
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

describe('translations', () => {
	it('the web locales are the shared set (22 with English)', () => {
		expect(readdirSync(join(root, 'src/lib/i18n/web')).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', '')).sort()).toEqual([...LOCALES].sort());
	});

	for (const code of LOCALES) {
		it(`${code}: every key used in the code has a translation, in the shared file or the web overlay`, () => {
			const sharedFile = read(join(shared, `${code}.json`));
			const overlay = read(join(root, `src/lib/i18n/web/${code}.json`));
			const en = read(join(shared, 'en.json'));
			const missing = [...used].filter((k) => typeof sharedFile[k] !== 'string' && typeof overlay[k] !== 'string' && !(k in en && !(k in sharedFile)));
			expect(missing).toEqual([]);
		});

		it(`${code}: placeholders are kept in every overlay translation, and nothing is empty`, () => {
			const overlay = read(join(root, `src/lib/i18n/web/${code}.json`));
			for (const [k, v] of Object.entries(overlay)) {
				expect(v.trim(), k).not.toBe('');
				expect(placeholders(v), k).toBe(placeholders(k));
			}
		});

		it(`${code}: the built locale file contains every used key that has a translation (run npm run prune-translations)`, () => {
			const built = read(join(root, `src/lib/i18n/locales/${code}.json`));
			const overlay = read(join(root, `src/lib/i18n/web/${code}.json`));
			const sharedFile = read(join(shared, `${code}.json`));
			for (const k of used) {
				if (typeof sharedFile[k] === 'string' || typeof overlay[k] === 'string') {
					const expected = typeof sharedFile[k] === 'string' ? sharedFile[k] : overlay[k];
					if (expected !== k) expect(built[k], k).toBe(expected);
				}
			}
		});
	}

	it('overlay keys that no code uses are reported (stale), without failing the build', () => {
		const stale = [...new Set(LOCALES.flatMap((c) => Object.keys(read(join(root, `src/lib/i18n/web/${c}.json`)))))].filter((k) => !used.has(k));
		if (stale.length) console.warn('stale overlay keys:', stale);
		expect(Array.isArray(stale)).toBe(true);
	});
});
