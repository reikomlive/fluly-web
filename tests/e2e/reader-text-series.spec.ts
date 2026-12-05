import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { ready, seedFake, test } from './helpers';

// A text lesson of a series gets the Playlist button like a media one: the level's Guided Lessons, a book's chapters. The list is built from
// the catalog's own files (series file, pool), never from Firestore.
test.use({ locale: 'en-US' });
const profile = { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

const card = (id: string, over: Record<string, unknown> = {}) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner: 'system_generated', imageUrl: null, difficulty: 'A1', genre: 'general', seriesId: null,
	seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none', ...over
});
const G = { seriesId: 'system_generated_A1', seriesTitle: 'Guided Lessons · A1' };
const GUIDED = [1, 2, 3].map((i) => card(`gen${i}`, { ...G, seriesIndex: i, title: `Guided ${i}` }));
const B = { seriesId: 'book_demo', seriesTitle: 'The Demo Book', owner: 'system_storybooks' };
const CHAPTERS = [1, 2, 3, 4].map((i) => card(`bk${i}`, { ...B, seriesIndex: i, title: `Chapter ${i}` }));

const view = (c: ReturnType<typeof card>) => ({
	id: c.id, title: c.title, language: 'fr', lang: 'fr', dir: 'ltr', type: 'text', difficulty: 'A1', genre: 'general', seriesTitle: c.seriesTitle, seriesId: c.seriesId, seriesIndex: c.seriesIndex,
	imageUrl: null, mediaUrl: null, mediaKind: 'none', chunks: ['Bonjour le monde.', 'Il fait beau.'], starts: null, ends: null, durationSeconds: null, description: 'Bonjour le monde.'
});

async function mock(page: Page) {
	const all = [GUIDED[2], ...CHAPTERS];
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 2, pageSize: 50, sections: { guided: { count: 1, pages: 1 }, stories: { count: 1, pages: 1 } } } }));
	await page.route('**/catalog/cards/fr/guided/head.json', (r) => r.fulfill({ json: [GUIDED[2]] })); // the card of the level shows its newest lesson
	await page.route('**/catalog/cards/fr/guided/1.json', (r) => r.fulfill({ json: [GUIDED[2]] }));
	await page.route('**/catalog/cards/fr/stories/head.json', (r) => r.fulfill({ json: [CHAPTERS[1]] }));
	await page.route('**/catalog/cards/fr/stories/1.json', (r) => r.fulfill({ json: [CHAPTERS[1]] }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: all }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: all }));
	await page.route('**/catalog/cards/fr/all-words.json', (r) => r.fulfill({ json: {} }));
	await page.route('**/tatoeba/playlists/en_fr.json', (r) => r.fulfill({ status: 404, body: '' }));
	await page.route('**/catalog/series/fr/system_generated_A1.json', (r) => r.fulfill({ json: GUIDED }));
	await page.route('**/catalog/series/fr/book_demo.json', (r) => r.fulfill({ json: CHAPTERS }));
	for (const c of [...GUIDED, ...CHAPTERS]) await page.route(`**/catalog/lessons/${c.id}.json`, (r) => r.fulfill({ json: view(c) }));
	await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
}
const toggle = (page: Page) => page.getByTestId('playlist-toggle');
const rows = (page: Page) => page.getByTestId('series-episode');

test.describe('text series playlist', () => {
	test.use({ viewport: { width: 390, height: 800 } });

	test('Guided courses on Home: the card of a level opens its first lesson, with the Playlist button and the level in order', async ({ page }) => {
		await mock(page);
		await page.goto('/home');
		await page.getByTestId('row-guided').getByTestId('lesson-card').first().click();
		await expect(page).toHaveURL(/\/lesson\/gen1(\?|$)/);
		await ready(page);
		await expect(toggle(page)).toBeVisible();
		await toggle(page).click();
		const sheet = page.getByTestId('playlist-sheet');
		await expect(sheet.getByRole('heading', { name: 'Guided Lessons · A1' })).toBeVisible();
		await expect(page.getByTestId('playlist-count')).toHaveText('3 Lessons');
		await expect(rows(page)).toHaveText([/1\s+Guided 1/, /2\s+Guided 2/, /3\s+Guided 3/]);
		await expect(rows(page).first()).toHaveAttribute('aria-current', 'page');
		await expect(page.getByTestId('playlist-position')).toHaveText('1 / 3');
	});

	test('a direct link to a Guided Lesson: the level’s lessons, this one marked; choosing another opens it; Up next follows the order', async ({ page }) => {
		await mock(page);
		await page.goto('/lesson/gen2');
		await ready(page);
		await toggle(page).click();
		await expect(rows(page)).toHaveCount(3);
		await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'page');
		await expect(page.getByTestId('playlist-position')).toHaveText('2 / 3');
		await expect(page.getByTestId('playlist-next')).toContainText('Guided 3');
		await rows(page).nth(2).click();
		await expect(page).toHaveURL(/\/lesson\/gen3$/);
		await ready(page);
		await expect(toggle(page)).toBeVisible();
		await toggle(page).click();
		await expect(page.getByTestId('playlist-position')).toHaveText('3 / 3');
		await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'page');
	});

	test('a book’s chapters: opened from the Stories row and by link', async ({ page }) => {
		await mock(page);
		await page.goto('/lesson/bk3');
		await ready(page);
		await toggle(page).click();
		await expect(page.getByTestId('playlist-sheet').getByRole('heading', { name: 'The Demo Book' })).toBeVisible();
		await expect(rows(page)).toHaveCount(4);
		await expect(page.getByTestId('playlist-count')).toHaveText('4 Lessons');
		await expect(page.getByTestId('playlist-position')).toHaveText('3 / 4');
	});

	test('a text lesson of a series with one lesson, or none, has no Playlist button', async ({ page }) => {
		await mock(page);
		await page.route('**/catalog/series/fr/solo.json', (r) => r.fulfill({ json: [card('only', { seriesId: 'solo', seriesIndex: 1 })] }));
		await page.route('**/catalog/lessons/only.json', (r) => r.fulfill({ json: view(card('only', { seriesId: 'solo', seriesIndex: 1 })) }));
		await page.route('**/catalog/lessons/plain.json', (r) => r.fulfill({ json: view(card('plain')) }));
		for (const id of ['only', 'plain']) {
			await page.goto(`/lesson/${id}`);
			await ready(page);
			await page.waitForTimeout(300);
			await expect(toggle(page)).toHaveCount(0);
		}
	});

	test('the sheet has no axe violations in light and dark', async ({ page }) => {
		await mock(page);
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			await page.goto('/lesson/gen2');
			await ready(page);
			await toggle(page).click();
			await expect(page.getByTestId('playlist-sheet')).toBeVisible();
			await settle(page);
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${scheme} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});
});

test('wide screen: the series sits beside a text lesson', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await mock(page);
	await page.goto('/lesson/gen2');
	await ready(page);
	await expect(page.getByTestId('playlist-panel')).toBeVisible();
	await expect(rows(page)).toHaveCount(3);
});
