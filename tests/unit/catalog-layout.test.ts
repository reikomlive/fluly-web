import { existsSync, mkdtempSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCatalog, CARD_PAGE_SIZE, POOL_SIZE } from '../../scripts/lib/catalog-builder';
import type { CardManifest, LessonCard } from '../../src/lib/domain/card';

const codebase = process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase';
const assets = resolve(codebase, 'apps/fluly/assets');
const storybooks = resolve(codebase, 'apps/fluly/build/web/storybooks');

describe.skipIf(!existsSync(assets) || !existsSync(storybooks))('card catalog layout (real catalog)', () => {
	let dir = '';
	const read = <T>(...p: string[]) => JSON.parse(readFileSync(join(dir, ...p), 'utf8')) as T;
	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), 'fluly-cards-'));
		buildCatalog({ assetsDir: assets, storybooksDir: storybooks, outDir: null, cardsDir: dir });
	});
	afterAll(() => rmSync(dir, { recursive: true, force: true }));

	it('manifest counts match the page files, with 50 cards per page, newest first', () => {
		const m = read<CardManifest>('en', 'manifest.json');
		let total = 0;
		for (const [section, info] of Object.entries(m.sections)) {
			total += info!.count;
			expect(info!.pages).toBe(Math.ceil(info!.count / CARD_PAGE_SIZE));
			let n = 0;
			let last = Infinity;
			for (let p = 1; p <= info!.pages; p++) {
				const page = read<LessonCard[]>('en', section, `${p}.json`);
				expect(page.length).toBeLessThanOrEqual(CARD_PAGE_SIZE);
				for (const c of page) {
					const t = c.createdAt ? Date.parse(c.createdAt) : 0;
					expect(t).toBeLessThanOrEqual(last);
					last = t;
				}
				n += page.length;
			}
			expect(n).toBe(info!.count);
			expect(read<LessonCard[]>('en', section, 'head.json').length).toBe(Math.min(12, info!.count));
		}
		expect(total).toBe(m.total);
	});

	it('the for-you pool spreads over levels, and pool-words.json has the word counts of every pool lesson', () => {
		const pool = read<LessonCard[]>('en', 'pool.json');
		expect(pool.length).toBeLessThanOrEqual(POOL_SIZE);
		const words = read<Record<string, [number, string]>>('en', 'pool-words.json');
		expect(pool.every((c) => Array.isArray(words[c.id]) && typeof words[c.id][0] === 'number')).toBe(true);
		expect(new Set(pool.map((c) => c.difficulty)).size).toBeGreaterThan(1);
		expect(pool.some((c) => 'sample' in c)).toBe(false);
	});

	it('budgets: every page file <= 15 KB gzip and the home first render <= 40 KB gzip, for every language', () => {
		const gz = (...p: string[]) => gzipSync(readFileSync(join(dir, ...p)), { level: 9 }).length;
		let worstHome = 0;
		let worstPage = 0;
		for (const lang of readdirSync(dir).filter((f) => !f.startsWith('_'))) {
			let home = gz(lang, 'manifest.json') + gz(lang, 'pool.json');
			for (const section of readdirSync(join(dir, lang)).filter((f) => !f.endsWith('.json'))) {
				home += gz(lang, section, 'head.json');
				for (const f of readdirSync(join(dir, lang, section))) worstPage = Math.max(worstPage, gz(lang, section, f));
			}
			worstHome = Math.max(worstHome, home);
		}
		expect(worstPage).toBeLessThanOrEqual(15 * 1024);
		expect(worstHome).toBeLessThanOrEqual(40 * 1024);
	});
});
