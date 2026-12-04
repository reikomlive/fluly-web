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
const video = (id: string, extra: Record<string, unknown> = {}) => card(id, 'A1', 'system_native', { type: 'video', mediaKind: 'video', ...extra });
const SEC: Record<string, string> = { system_course: 'guided', system_podcast: 'audio', system_storybooks: 'stories', system_native: 'native' };
const sec = (c: Card) => SEC[c.owner] ?? 'other';
const profile = { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };

/** The pool, a head per section, and further pages of the sections (the next recommendations read them). */
async function mockCatalog(page: Page, pool: Card[], pages: Record<string, Card[][]> = {}, requested: string[] = [], all: Card[] | null = pool) {
	// Cards the section pages add to the pool: the manifest counts them. all.json is the catalog (null: not available, the pages stand in).
	const everyId = new Set(pool.map((c) => c.id));
	for (const p of Object.values(pages)) for (const c of p.flat()) everyId.add(c.id);
	const sections: Record<string, { count: number; pages: number }> = {};
	for (const c of pool) (sections[sec(c)] ??= { count: 0, pages: 0 }).count++;
	for (const [s, list] of Object.entries(pages)) (sections[s] ??= { count: 0, pages: 0 }).pages = list.length;
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: all ? all.length : everyId.size, pageSize: 50, sections } }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: pool }));
	await page.route('**/catalog/cards/fr/all.json', (r) => (all ? r.fulfill({ json: all }) : r.fulfill({ status: 404, body: '' })));
	await page.route('**/catalog/cards/fr/pool-words.json', (r) => r.fulfill({ json: {} }));
	await page.route('**/catalog/cards/fr/*/head.json', (r) => r.fulfill({ json: pool.filter((c) => sec(c) === r.request().url().split('/').at(-2)).slice(0, 4) }));
	await page.route(/\/catalog\/cards\/fr\/\w+\/\d+\.json$/, (r) => {
		const [s, n] = r.request().url().split('/').slice(-2);
		requested.push(`${s}/${n.replace('.json', '')}`);
		return r.fulfill({ json: pages[s]?.[Number(n.replace('.json', '')) - 1] ?? [] });
	});
}
const titles = async (page: Page) => (await page.getByTestId('rv-list').getByTestId('lesson-card').allTextContents()).map((t) => t.match(/Lesson (\w+)/)?.[1]);

test.describe('Recommended videos: See all', () => {
	test.beforeEach(async ({ page }) => {
		await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204 }));
	});

	test('See all opens the full list: videos only, each YouTube video once, without the one Today offers', async ({ page }) => {
		const yt = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
		const pool = [video('v1', { imageUrl: yt('AAAAAAAAAAA') }), video('v1_copy', { imageUrl: yt('AAAAAAAAAAA') }), video('v2', { imageUrl: yt('BBBBBBBBBBB') }), video('v3', { imageUrl: yt('CCCCCCCCCCC') }), card('t1', 'A1', 'system_storybooks')];
		await mockCatalog(page, pool);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/home');
		const plan = (await page.getByTestId('plan-lesson').textContent()) ?? '';
		await page.getByTestId('see-all-videos').click();
		await expect(page).toHaveURL(/\/home\?videos=recommended/);
		await expect(page.getByRole('heading', { name: 'Recommended videos' })).toBeVisible();
		await expect(page.getByTestId('rv-list').getByTestId('lesson-card').first()).toBeVisible();
		const shown = await titles(page);
		expect(shown).not.toContain('t1');
		expect(shown.filter((t) => t === 'v1' || t === 'v1_copy').length).toBeLessThanOrEqual(1);
		for (const id of ['v1', 'v1_copy', 'v2', 'v3']) if (plan.includes(`Lesson ${id}`)) expect(shown).not.toContain(id);
		// Today's video is left out only when Today's plan is a video: its identity travels in the link
		if (/Lesson (v1|v1_copy)/.test(plan)) expect(shown).not.toContain('v1');
	});

	test('search matches title, genre, series and tags; filters sort Newest and Oldest; focus returns to Filters', async ({ page }) => {
		const pool = [
			video('a', { title: 'Le chat', tags: ['animaux'], createdAt: '2026-01-01T00:00:00Z' }),
			video('b', { title: 'La mer', genre: 'travel', createdAt: '2026-03-01T00:00:00Z' }),
			video('c', { title: 'Le vent', seriesTitle: 'Voyages', difficulty: 'intermediate', createdAt: '2026-02-01T00:00:00Z' })
		].map((c) => ({ ...c, title: `Lesson ${c.id} ${c.title}` }));
		await mockCatalog(page, pool);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/home?videos=recommended');
		await expect(page.getByTestId('rv-list').getByTestId('lesson-card')).toHaveCount(3);

		await page.getByTestId('rv-search-toggle').click();
		const search = page.getByTestId('rv-search');
		await expect(search).toBeFocused();
		await search.fill('animaux');
		await expect.poll(() => titles(page)).toEqual(['a']);
		await search.fill('travel');
		await expect.poll(() => titles(page)).toEqual(['b']);
		await search.fill('voyages');
		await expect.poll(() => titles(page)).toEqual(['c']);
		await search.fill('zzz');
		await expect(page.getByTestId('rv-none')).toContainText('No videos match your search or filters.');
		await page.getByTestId('rv-search-clear').click();
		await expect.poll(() => titles(page)).toHaveLength(3);
		await page.getByTestId('rv-search-toggle').click();
		await expect(page.getByTestId('rv-search-toggle')).toBeFocused();

		await page.getByTestId('rv-filters').click();
		await expect(page.getByTestId('rv-sheet')).toBeVisible();
		await page.getByTestId('rv-sort-Newest').click();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('rv-sheet')).toHaveCount(0);
		await expect(page.getByTestId('rv-filters')).toBeFocused();
		expect(await titles(page)).toEqual(['b', 'c', 'a']);
		await page.getByTestId('rv-filters').click();
		await page.getByTestId('rv-sort-Oldest').click();
		await page.getByTestId('rv-level-B2').click();
		await page.keyboard.press('Escape');
		expect(await titles(page)).toEqual(['c']);
		await page.getByTestId('rv-filters').click();
		await page.getByTestId('rv-reset').click();
		await page.keyboard.press('Escape');
		expect((await titles(page)).sort()).toEqual(['a', 'b', 'c']); // the ranking decides the order
	});

	test('Load more recommendations ranks the next catalog pages: never a repeat, no section that cannot hold videos, gone at the end', async ({ page }) => {
		const pool = [video('p1'), video('p2')];
		const requested: string[] = [];
		await mockCatalog(page, pool, { native: [[video('p2'), video('n1'), video('n2'), card('t', 'A1', 'system_native')]], guided: [[video('g1')]] }, requested, null);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/home?videos=recommended');
		await expect(page.getByTestId('rv-list').getByTestId('lesson-card')).toHaveCount(5);
		const shown = await titles(page);
		expect(new Set(shown).size).toBe(5);
		expect(shown).not.toContain('t');
		expect(requested.sort()).toEqual(['guided/1', 'native/1']);
		await expect(page.getByTestId('rv-more')).toHaveCount(0);
	});

	test('with no video in the pool the next page loads by itself, and the page has no accessibility violations', async ({ page }) => {
		await mockCatalog(page, [card('t1', 'A1', 'system_storybooks')], { native: [[video('n1')]] }, [], null);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/home?videos=recommended');
		// no video in the pool and the page is within reach: it loads the next page by itself
		await expect(page.getByTestId('rv-list').getByTestId('lesson-card')).toHaveCount(1);
		await page.getByTestId('rv-search-toggle').click();
		await page.getByTestId('rv-filters').click();
		await expect(page.getByTestId('rv-sheet')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => v.id)).toEqual([]);
	});
});
