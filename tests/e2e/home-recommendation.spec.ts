import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

const card = (id: string, difficulty: string, owner: string, extra: Record<string, unknown> = {}) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner, imageUrl: null, difficulty, genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z',
	createdAtKind: 'string', mediaKind: 'none', ...extra
});
type Card = ReturnType<typeof card>;
const SEC: Record<string, string> = { system_course: 'guided', system_podcast: 'audio', system_storybooks: 'stories', system_native: 'native' };
const sec = (c: Card) => SEC[c.owner] ?? 'other';

/** Pool, heads, and section pages (the feed's refill reads pages 1..n). */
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
	await page.route('**/catalog/cards/fr/pool-words.json', (r) => (requested.push('pool-words'), r.fulfill({ json: {} })));
	await page.route('**/catalog/cards/fr/*/head.json', (r) => {
		const s = r.request().url().split('/').at(-2)!;
		return r.fulfill({ json: pool.filter((c) => sec(c) === s).slice(0, 4) });
	});
	await page.route(/\/catalog\/cards\/fr\/\w+\/\d+\.json$/, (r) => {
		const [s, n] = r.request().url().split('/').slice(-2);
		requested.push(`${s}/${n.replace('.json', '')}`);
		return r.fulfill({ json: pages[s]?.[Number(n.replace('.json', '')) - 1] ?? [] });
	});
}
const profile = (level = 'A1') => ({ currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: level }, displayName: 'Ana', email: 'a@b.c' });
const word = (w: string, status: number) => ({ word: w, translation: '', language: 'fr', status, lastReviewed: { seconds: 1, nanoseconds: 0 }, createdAt: { seconds: 1, nanoseconds: 0 } });

test.describe('Home recommendations (RecommendationBloc parity)', () => {
	test('the candidates are every lesson of the language: one that is only in all.json reaches For You (or Today), once, and the feed ends without paging', async ({ page }) => {
		const pool = Array.from({ length: 12 }, (_, i) => card(`p${String(i).padStart(2, '0')}`, 'A1', 'system_storybooks'));
		const deep = Array.from({ length: 5 }, (_, i) => card(`deep${i}`, 'A1', 'system_storybooks'));
		const requested: string[] = [];
		await mockCatalog(page, pool, { stories: [[...pool, ...deep]] }, requested, [...pool, ...deep]);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: profile() } } });
		await page.goto('/home');
		const feed = page.getByTestId('for-you');
		await expect(page.getByTestId('for-you-end')).toBeVisible({ timeout: 15000 });
		const titles = await feed.getByTestId('lesson-card').allTextContents();
		const plan = (await page.getByTestId('plan-lesson').textContent()) ?? '';
		const all = [...titles.map((t) => t.match(/Lesson (\w+)/)![1]), ...(plan.match(/Lesson (\w+)/) ? [plan.match(/Lesson (\w+)/)![1]] : [])];
		expect(new Set(all).size).toBe(all.length); // nothing twice
		expect(all.filter((id) => id.startsWith('deep')).length).toBe(5); // every all.json only lesson is offered
		expect(requested.filter((r) => /^stories\/\d+$/.test(r))).toEqual([]); // the catalog is covered: no section page is read
	});

	test('For You is an endless feed at the end: ten at a time, refilled from further pages, never repeating, then the end', async ({ page }) => {
		const pool = Array.from({ length: 23 }, (_, i) => card(`p${String(i).padStart(2, '0')}`, 'A1', 'system_storybooks'));
		const extra = Array.from({ length: 6 }, (_, i) => card(`x${i}`, 'A1', 'system_storybooks'));
		const requested: string[] = [];
		await mockCatalog(page, pool, { stories: [[...pool.slice(0, 5), ...extra]] }, requested, null);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: profile() } } });
		await page.goto('/home');
		const feed = page.getByTestId('for-you');
		await expect(feed.getByTestId('lesson-card').first()).toBeVisible();
		// pages of ten (a short page keeps loading while the end of the feed is within 600px of the screen)
		expect((await feed.getByTestId('lesson-card').count()) % 10).toBe(0);
		for (let i = 0; i < 4; i++) {
			await page.getByTestId('for-you-feed').evaluate((el) => el.scrollIntoView({ block: 'end' }));
			await page.mouse.wheel(0, 4000);
		}
		await expect(page.getByTestId('for-you-end')).toBeVisible();
		const titles = await feed.getByTestId('lesson-card').allTextContents();
		// 23 pool lessons less the one in Today's plan, plus the 6 new ones from the stories pages: nothing twice
		expect(titles.length).toBe(28);
		expect(new Set(titles).size).toBe(28);
		expect(requested).toContain('stories/1');
		expect(requested).not.toContain('pool-words'); // fewer than 15 saved words: coverage does not count, so no word counts are fetched
	});

	test('guests get no For You feed and no recommended videos, as in the app', async ({ page }) => {
		await mockCatalog(page, [card('a', 'A1', 'system_storybooks'), card('v', 'A1', 'system_native', { type: 'video', mediaKind: 'video' })]);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/home');
		await expect(page.getByTestId('see-library')).toBeVisible();
		await expect(page.getByTestId('for-you-feed')).toHaveCount(0);
		await expect(page.getByTestId('recommended-videos')).toHaveCount(0);
	});

	test('Recommended videos: ranked videos only, each YouTube video once, never the one Today already offers', async ({ page }) => {
		const yt = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
		const v = (id: string, ytid: string, d = 'A1') => card(id, d, 'system_native', { type: 'video', mediaKind: 'video', imageUrl: yt(ytid) });
		await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204 }));
		await mockCatalog(page, [v('v1', 'AAAAAAAAAAA'), v('v1_copy', 'AAAAAAAAAAA'), v('v2', 'BBBBBBBBBBB'), v('v3', 'CCCCCCCCCCC'), card('t1', 'A1', 'system_storybooks')]);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: profile() } } });
		await page.goto('/home');
		const plan = (await page.getByTestId('plan-lesson').textContent()) ?? '';
		const row = page.getByTestId('row-videos');
		await expect(row.getByTestId('lesson-card').first()).toBeVisible();
		const titles = (await row.getByTestId('lesson-card').allTextContents()).map((t) => t.match(/Lesson (\w+)/)?.[1]);
		expect(titles).not.toContain('t1');
		expect(titles.filter((t) => t === 'v1' || t === 'v1_copy').length).toBeLessThanOrEqual(1);
		for (const id of ['v1', 'v1_copy', 'v2', 'v3']) if (plan.includes(`Lesson ${id}`)) expect(titles).not.toContain(id);
	});

	test('a confident placement result sets the level the lessons are ranked for; an unsure one is ignored', async ({ page }) => {
		const pool = [card('easy', 'A1', 'system_storybooks'), card('mid', 'B2', 'system_storybooks')];
		await mockCatalog(page, pool);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: profile('A1') } }, placementProfiles: { 'u1/fr': { overallLevel: 'B2', overallConfidence: 0.8 } } });
		await page.goto('/home');
		await expect(page.getByTestId('plan-lesson')).toContainText('Lesson mid');
	});

	test('an unsure placement result does not change the level', async ({ page }) => {
		await mockCatalog(page, [card('easy', 'A1', 'system_storybooks'), card('mid', 'B2', 'system_storybooks')]);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: profile('A1') } }, placementProfiles: { 'u1/fr': { overallLevel: 'B2', overallConfidence: 0.4 } } });
		await page.goto('/home');
		await expect(page.getByTestId('plan-lesson')).toContainText('Lesson easy');
	});

	test('with 15 or more saved words the pool\'s word counts are fetched and rank the lesson whose words the learner knows first', async ({ page }) => {
		const words = ['le', 'chat', 'dort', 'il', 'fait', 'beau', 'la', 'maison', 'est', 'grande', 'un', 'chien', 'mange', 'pain', 'et', 'nous'];
		const pool = [card('hard', 'A1', 'system_storybooks', { createdAt: '2026-06-01T00:00:00Z' }), card('easy', 'A1', 'system_storybooks')];
		await mockCatalog(page, pool);
		await page.route('**/catalog/cards/fr/pool-words.json', (r) =>
			r.fulfill({ json: { easy: [20, 'le 5 chat 4 dort 3 il 2 fait 2 beau 2 la 2'], hard: [20, 'considérations 4 épistémologiques 4 paradigmes 4 contemporaines 4 réévaluation 4'] } })
		);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: profile('A1') } }, vocab: { u1: Object.fromEntries(words.map((w) => [w, word(w, 4)])) } });
		const fetched = page.waitForRequest('**/catalog/cards/fr/pool-words.json');
		await page.goto('/home');
		await fetched;
		await expect(page.getByTestId('plan-lesson')).toContainText('Lesson easy'); // newer "hard" would win without coverage
	});
});
