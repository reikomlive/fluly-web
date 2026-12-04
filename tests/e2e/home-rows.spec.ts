import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

const card = (id: string, difficulty: string, owner: string, extra: Record<string, unknown> = {}) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner, imageUrl: null, difficulty, genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z',
	createdAtKind: 'string', mediaKind: 'none', ...extra
});
type Card = ReturnType<typeof card>;
const video = (id: string, owner: string, extra: Record<string, unknown> = {}) => card(id, 'beginner', owner, { type: 'video', mediaKind: 'video', ...extra });
const profile = { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const many = (prefix: string, n: number, make: (id: string, i: number) => Card) => Array.from({ length: n }, (_, i) => make(`${prefix}${String(i).padStart(2, '0')}`, i));
const pageOf = (cards: Card[], n: number) => cards.slice((n - 1) * 50, n * 50);

interface Catalog {
	sections?: Record<string, Card[]>;
	facets?: Record<string, Card[]>;
}
/** The split catalog: manifest (sections and facets), pool, heads of twelve and pages of fifty, with every request recorded. */
async function mockCatalog(page: Page, c: Catalog, requested: string[] = []) {
	const sections: Record<string, { count: number; pages: number }> = {};
	for (const [s, l] of Object.entries(c.sections ?? {})) sections[s] = { count: l.length, pages: Math.ceil(l.length / 50) };
	const facets: Record<string, { count: number; pages: number }> = {};
	for (const [s, l] of Object.entries(c.facets ?? {})) facets[s] = { count: l.length, pages: Math.ceil(l.length / 50) };
	const all = [...Object.values(c.sections ?? {}).flat()];
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: all.length, pageSize: 50, sections, ...(Object.keys(facets).length ? { facets } : {}) } }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: all.slice(0, 160) }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: all }));
	await page.route('**/catalog/cards/fr/pool-words.json', (r) => r.fulfill({ json: {} }));
	await page.route(/\/catalog\/cards\/fr\/(?:(genre|course)\/)?([\w-]+)\/(head|\d+)\.json$/, (r) => {
		const [, kind, name, file] = /\/fr\/(?:(genre|course)\/)?([\w-]+)\/(head|\d+)\.json$/.exec(r.request().url())!;
		const key = kind ? `${kind}/${name}` : name;
		requested.push(`${key}/${file}`);
		const list = (kind ? c.facets?.[key] : c.sections?.[key]) ?? [];
		return r.fulfill({ json: file === 'head' ? list.slice(0, 12) : pageOf(list, Number(file)) });
	});
}
const rowCards = (page: Page, id: string) => page.getByTestId(`row-${id}`).getByTestId('lesson-card');
const scrollEnd = (page: Page, id: string) => page.getByTestId(`row-${id}`).evaluate((el) => (el.scrollLeft = el.scrollWidth));

test.describe('Home: Immersion, genre and course rows', () => {
	test.beforeEach(async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
	});

	test('the first four genres of the app with lessons get a row, each fetched only when it comes near the screen', async ({ page }) => {
		const gen = (key: string, n = 3) => many(`${key}_`, n, (id) => card(id, 'beginner', 'system_course', { genre: key, type: 'video', mediaKind: 'video' }));
		const facets = { 'genre/music': gen('music'), 'genre/tech': gen('tech'), 'genre/science': gen('science'), 'genre/history': gen('history'), 'genre/crime': gen('crime'), 'genre/travel': gen('travel') };
		const requested: string[] = [];
		await mockCatalog(page, { sections: { guided: [card('g1', 'beginner', 'system_course')], stories: many('s', 4, (id) => card(id, 'beginner', 'system_storybooks')) }, facets }, requested);
		await page.goto('/home');
		await expect(page.getByTestId('row-guided')).toBeVisible();
		const titles = page.locator('[data-testid^="facet-genre-"] h2');
		// the app's order is Science, History, Tech, News, Vlogs, Travel, Crime...: the first four that have lessons
		await expect(titles).toHaveText(['Science & Knowledge', 'History', 'Tech & Innovation', 'Travel & Escape']);
		await expect(page.getByTestId('facet-genre-music')).toHaveCount(0);
		await expect(page.getByTestId('facet-genre-crime')).toHaveCount(0);
		await page.getByTestId('facet-genre-travel').scrollIntoViewIfNeeded();
		await expect(rowCards(page, 'genre-travel')).toHaveCount(3);
		expect(requested).toContain('genre/travel/head');
		expect(requested).not.toContain('genre/music/head');
		expect(requested.some((r) => /\/\d+$/.test(r) && r.startsWith('genre/'))).toBe(false); // three lessons: no page needed
	});

	test('a genre row pages sideways: the next catalog page loads when the end is near, never a card twice, then stops', async ({ page }) => {
		const science = many('sci', 70, (id, i) => card(id, 'beginner', 'system', { genre: 'science', type: 'video', mediaKind: 'video', createdAt: `2026-01-${String(28 - (i % 28)).padStart(2, '0')}T00:00:00Z` }));
		const requested: string[] = [];
		await mockCatalog(page, { sections: { guided: [card('g1', 'beginner', 'system_course')] }, facets: { 'genre/science': science } }, requested);
		await page.goto('/home');
		const row = page.getByTestId('facet-genre-science');
		await row.scrollIntoViewIfNeeded();
		await expect(rowCards(page, 'genre-science')).toHaveCount(12);
		await scrollEnd(page, 'genre-science');
		await expect.poll(() => rowCards(page, 'genre-science').count()).toBeGreaterThan(12);
		for (let i = 0; i < 12; i++) {
			await scrollEnd(page, 'genre-science');
			await page.waitForTimeout(100);
		}
		await expect.poll(() => rowCards(page, 'genre-science').count()).toBe(70);
		const titles = await rowCards(page, 'genre-science').allTextContents();
		expect(new Set(titles).size).toBe(70);
		expect(requested.filter((r) => r.startsWith('genre/science/') && r !== 'genre/science/head').sort()).toEqual(['genre/science/1', 'genre/science/2']);
		await expect(page.getByTestId('row-genre-science').locator('[aria-busy="true"]')).toHaveCount(0);
	});

	test('Immersion starts from the native videos the Home already has, shows one card per series, and keeps paging them', async ({ page }) => {
		const native = many('nv', 60, (id, i) => video(id, 'system_native', { seriesId: i < 4 ? 'chan' : null, seriesIndex: i < 4 ? i + 1 : null }));
		const requested: string[] = [];
		await mockCatalog(page, { sections: { guided: [card('g1', 'beginner', 'system_course')], native }, facets: {} }, requested);
		await page.goto('/home');
		await expect(page.getByRole('heading', { name: 'Immersion' })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Native videos' })).toHaveCount(0);
		// twelve heads, the first four of one channel counted once
		await expect(rowCards(page, 'native')).toHaveCount(9);
		await scrollEnd(page, 'native');
		await expect.poll(() => rowCards(page, 'native').count()).toBeGreaterThan(9);
		await expect(page.getByTestId('see-all-native')).toHaveAttribute('href', '/home/browse?type=native');
	});

	test('course lessons get Stories, News, Bites and Grammar Tips rows when the language has them', async ({ page }) => {
		const course = (type: string, n: number) => many(`${type}_`, n, (id) => card(id, 'beginner', 'system_course', { type }));
		await mockCatalog(page, { sections: { guided: [card('g1', 'beginner', 'system_course')] }, facets: { 'course/news': course('news', 2), 'course/grammar': course('grammar', 1), 'course/story': course('story', 3) } });
		await page.goto('/home');
		const titles = page.locator('[data-testid^="facet-course-"] h2');
		await expect(titles).toHaveText(['Stories', 'News', 'Grammar Tips']);
		await page.getByTestId('facet-course-grammar').scrollIntoViewIfNeeded();
		await expect(rowCards(page, 'course-story')).toHaveCount(3);
	});

	test('no facets in the catalog: no genre or course rows, and no accessibility violations on the Home', async ({ page }) => {
		await mockCatalog(page, { sections: { guided: [card('g1', 'beginner', 'system_course')], stories: many('s', 4, (id) => card(id, 'beginner', 'system_storybooks')) } });
		await page.goto('/home');
		await expect(page.getByTestId('row-guided')).toBeVisible();
		await expect(page.locator('[data-testid^="facet-genre-"], [data-testid^="facet-course-"]')).toHaveCount(0);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => v.id)).toEqual([]);
	});

	test('with genre rows on the page there are no accessibility violations', async ({ page }) => {
		const facets = { 'genre/science': many('sci', 5, (id) => card(id, 'beginner', 'system', { genre: 'science', type: 'video', mediaKind: 'video' })) };
		await mockCatalog(page, { sections: { guided: [card('g1', 'beginner', 'system_course')], native: [video('nv1', 'system_native')] }, facets });
		await page.goto('/home');
		await page.getByTestId('facet-genre-science').scrollIntoViewIfNeeded();
		await expect(rowCards(page, 'genre-science')).toHaveCount(5);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => v.id)).toEqual([]);
	});
});
