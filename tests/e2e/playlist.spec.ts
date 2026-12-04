import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const mk = (id: string, owner: string) => ({ id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner, imageUrl: null, difficulty: 'A1', genre: 'general', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none' });
const stories = Array.from({ length: 70 }, (_, i) => mk(`story_${String(i + 1).padStart(2, '0')}`, 'system_storybooks'));

async function catalog(page: Page) {
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 70, pageSize: 50, sections: { stories: { count: 70, pages: 2 } } } }));
	await page.route('**/catalog/cards/fr/stories/1.json', (r) => r.fulfill({ json: stories.slice(0, 50) }));
	await page.route('**/catalog/cards/fr/stories/2.json', (r) => r.fulfill({ json: stories.slice(50) }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: stories }));
}
const own = { title: 'Mine', language: 'fr', content: 'Un. Deux.', sentences: ['Un.', 'Deux.'] };

test.describe('/playlist/:type', () => {
	test('a catalog section is listed from the URL, with Load more', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await catalog(page);
		await page.goto('/playlist/stories');
		await expect(page.getByTestId('pl-title')).toHaveText('Stories');
		await expect(page.getByTestId('lesson-card')).toHaveCount(50);
		await expect(page.getByTestId('pl-count')).toContainText('70'); // the section's total from the manifest, not the 50 loaded so far
		await page.getByTestId('pl-more').click();
		await expect(page.getByTestId('lesson-card')).toHaveCount(70);
		await expect(page.getByTestId('pl-count')).toContainText('70');
		await expect(page.getByTestId('pl-more')).toHaveCount(0);
	});

	test('?ids keeps only those lessons, in that order, and ?lang picks the catalog language', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await catalog(page);
		await page.goto('/playlist/stories?lang=fr&ids=story_03,story_01,nope');
		await expect(page.getByTestId('lesson-card')).toHaveCount(2);
		const titles = await page.getByTestId('lesson-card').locator('.title').allInnerTexts();
		expect(titles).toEqual(['Lesson story_03', 'Lesson story_01']);
		await expect(page.getByTestId('pl-count')).toContainText('2');
	});

	test('?ids finds lessons that are far past the first page (all.json), not only the loaded pages', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await catalog(page);
		await page.goto('/playlist/stories?lang=fr&ids=story_60,story_01');
		await expect(page.getByTestId('lesson-card')).toHaveCount(2);
		expect(await page.getByTestId('lesson-card').locator('.title').allInnerTexts()).toEqual(['Lesson story_60', 'Lesson story_01']);
		await expect(page.getByTestId('pl-more')).toHaveCount(0);
	});

	test('a signed-in playlist id lists its lessons in stored order and skips the ones that cannot load', async ({ page }) => {
		await seedFake(page, {
			sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } },
			playlistDocs: { 'u1/pl1': { name: 'Morning', lessonIds: ['b', 'missing', 'a'] } },
			ownLessons: { 'u1/a': { ...own, title: 'Alpha' }, 'u1/b': { ...own, title: 'Bravo' } }
		});
		await page.goto('/playlist/pl1');
		await expect(page.getByTestId('pl-title')).toHaveText('Morning');
		await expect(page.getByTestId('lesson-card')).toHaveCount(2);
		expect(await page.getByTestId('lesson-card').locator('.title').allInnerTexts()).toEqual(['Bravo', 'Alpha']);
		await expect(page.getByTestId('lesson-card')).toHaveCount(2);
		await expect(page.getByTestId('lesson-card').first()).toHaveAttribute('href', '/lesson/b?list=pl1');
	});

	test('catalog lessons stored in a playlist are found in the playlist language, in stored order, next to own lessons', async ({ page }) => {
		await seedFake(page, {
			sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } },
			playlistDocs: { 'u1/dl': { name: 'Downloads', language: 'fr', lessonIds: ['story_60', 'a', 'gone', 'story_02'] } },
			ownLessons: { 'u1/a': { ...own, title: 'Alpha' } }
		});
		await catalog(page);
		await page.goto('/playlist/dl');
		await expect(page.getByTestId('pl-title')).toHaveText('Downloads');
		expect(await page.getByTestId('lesson-card').locator('.title').allInnerTexts()).toEqual(['Lesson story_60', 'Alpha', 'Lesson story_02']);
	});

	test('?kind=mine forces the playlist lookup even when the id equals a section name', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, playlistDocs: { 'u1/stories': { name: 'My stories', lessonIds: ['a'] } }, ownLessons: { 'u1/a': { ...own, title: 'Alpha' } } });
		await catalog(page);
		await page.goto('/playlist/stories?kind=mine');
		await expect(page.getByTestId('pl-title')).toHaveText('My stories');
		await expect(page.getByTestId('lesson-card')).toHaveCount(1);
	});

	test('an unknown playlist and a guest', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/playlist/nothing-here');
		await expect(page.getByTestId('pl-missing')).toBeVisible();
	});

	test('the static shell resolves the URL on the client (what the Hosting rewrite relies on)', async ({ page, request }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, playlistDocs: { 'u1/pl1': { name: 'Morning', lessonIds: [] } } });
		const shell = await (await request.get('/_shell')).text();
		await page.route('**/playlist/pl1', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: shell }));
		await page.goto('/playlist/pl1');
		await expect(page.getByTestId('pl-title')).toHaveText('Morning');
	});

	test('the library links its playlists here', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, playlists: { u1: [{ id: 'pl1', language: 'fr', name: 'Morning' }] } });
		await catalog(page);
		await page.goto('/library');
		await expect(page.getByTestId('playlists').getByRole('link', { name: 'Morning' })).toHaveAttribute('href', '/playlist/pl1');
	});

	test('accessibility: axe finds no WCAG A/AA violations', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await catalog(page);
		await page.goto('/playlist/stories');
		await expect(page.getByTestId('lesson-card').first()).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
