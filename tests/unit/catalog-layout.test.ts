import { existsSync, mkdtempSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCatalog, CARD_PAGE_SIZE, POOL_SIZE } from '../../scripts/lib/catalog-builder';
import { sectionOf, type CardManifest, type LessonCard } from '../../src/lib/domain/card';
import { facetsOfCard } from '../../src/lib/domain/facets';

const codebase = process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase';
const assets = resolve(codebase, 'apps/fluly/assets');
const storybooks = process.env.FLULY_STORYBOOKS_DIR ?? resolve(codebase, 'apps/fluly/build/web/storybooks');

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

	it('genre and course rows: every facet in the manifest has a head and pages that add up to its count, only for the lessons that belong in it', () => {
		const m = read<CardManifest>('fr', 'manifest.json');
		expect(Object.keys(m.facets ?? {}).length).toBeGreaterThan(0);
		for (const [facet, info] of Object.entries(m.facets ?? {})) {
			expect(info.pages).toBe(Math.ceil(info.count / CARD_PAGE_SIZE));
			const cards: LessonCard[] = [];
			for (let p = 1; p <= info.pages; p++) cards.push(...read<LessonCard[]>('fr', facet, `${p}.json`));
			expect(cards.length).toBe(info.count);
			expect(read<LessonCard[]>('fr', facet, 'head.json').map((c) => c.id)).toEqual(cards.slice(0, 12).map((c) => c.id));
			expect(cards.every((c) => facetsOfCard(c).includes(facet))).toBe(true);
		}
	});

	it('the for-you pool spreads over levels', () => {
		const pool = read<LessonCard[]>('en', 'pool.json');
		expect(pool.length).toBeLessThanOrEqual(POOL_SIZE);
		expect(new Set(pool.map((c) => c.difficulty)).size).toBeGreaterThan(1);
		expect(pool.some((c) => 'sample' in c)).toBe(false);
	});

	it('all-words.json has the word counts of every lesson of the language, every distinct word kept', () => {
		for (const lang of ['en', 'fr']) {
			const all = read<LessonCard[]>(lang, 'all.json');
			const words = read<Record<string, [number, string]>>(lang, 'all-words.json');
			expect(Object.keys(words).length).toBe(all.length);
			for (const c of all) {
				const [total, list] = words[c.id];
				const parts = list === '' ? [] : list.split(' ');
				let covered = 0;
				for (let i = 1; i < parts.length; i += 2) covered += Number(parts[i]);
				expect(covered).toBe(total); // nothing dropped: the kept words cover every token
			}
		}
	});

	it('all.json has every card of the language once, newest first, the pool and every page card included', () => {
		for (const lang of ['en', 'fr']) {
			const m = read<CardManifest>(lang, 'manifest.json');
			const all = read<LessonCard[]>(lang, 'all.json');
			expect(all.length).toBe(m.total);
			expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
			const time = (c: LessonCard) => (c.createdAt ? Date.parse(c.createdAt) || 0 : 0);
			for (let i = 1; i < all.length; i++) expect(time(all[i])).toBeLessThanOrEqual(time(all[i - 1]));
			const ids = new Set(all.map((c) => c.id));
			expect(read<LessonCard[]>(lang, 'pool.json').every((c) => ids.has(c.id))).toBe(true);
			for (const [section, info] of Object.entries(m.sections)) {
				for (let p = 1; p <= info!.pages; p++) expect(read<LessonCard[]>(lang, section, `${p}.json`).every((c) => ids.has(c.id))).toBe(true);
			}
			// Per section, the order of all.json is the order of the section's pages.
			const guided = read<LessonCard[]>(lang, 'guided', '1.json');
			expect(all.filter((c) => sectionOf(c) === 'guided').slice(0, guided.length).map((c) => c.id)).toEqual(guided.map((c) => c.id));
		}
	});

	it('all.json stays small: <= 40 KB gzip for every language', () => {
		let worst = 0;
		for (const lang of readdirSync(dir).filter((f) => !f.startsWith('_'))) worst = Math.max(worst, gzipSync(readFileSync(join(dir, lang, 'all.json')), { level: 9 }).length);
		expect(worst).toBeLessThanOrEqual(40 * 1024);
	});

	it('budgets: every page file <= 15 KB gzip and the home first render <= 40 KB gzip, for every language', () => {
		const gz = (...p: string[]) => gzipSync(readFileSync(join(dir, ...p)), { level: 9 }).length;
		let worstHome = 0;
		let worstPage = 0;
		for (const lang of readdirSync(dir).filter((f) => !f.startsWith('_'))) {
			let home = gz(lang, 'manifest.json') + gz(lang, 'pool.json');
			// words/ is fetched by a card on screen, genre/ and course/ by a Home row near the screen: none is first render data.
			for (const section of readdirSync(join(dir, lang)).filter((f) => !f.endsWith('.json') && !['words', 'genre', 'course'].includes(f))) {
				home += gz(lang, section, 'head.json');
				for (const f of readdirSync(join(dir, lang, section))) worstPage = Math.max(worstPage, gz(lang, section, f));
			}
			for (const kind of ['genre', 'course'].filter((k) => existsSync(join(dir, lang, k)))) {
				for (const facet of readdirSync(join(dir, lang, kind))) for (const f of readdirSync(join(dir, lang, kind, facet))) worstPage = Math.max(worstPage, gz(lang, kind, facet, f));
			}
			worstHome = Math.max(worstHome, home);
		}
		expect(worstPage).toBeLessThanOrEqual(15 * 1024);
		expect(worstHome).toBeLessThanOrEqual(40 * 1024);
	});
});
