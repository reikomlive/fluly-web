import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { ready, test } from './helpers';

test.use({ locale: 'en-US' });
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
const card = (id: string, index: number, series = 's_demo') => ({
	id, title: `Episode ${index}`, language: 'en', type: 'video', owner: 'x', imageUrl: null, difficulty: 'beginner', genre: 'x',
	seriesId: series, seriesTitle: 'Demo Series', seriesIndex: index, tags: [], durationSeconds: 60, createdAt: null, createdAtKind: 'missing', mediaKind: 'video'
});
const pool = [card('fs_other', 3), card('fs_video', 2), card('fs_first', 1), card('unrelated', 1, 's_else')];

test.describe('desktop media workspace', () => {
	test.use({ viewport: { width: 1280, height: 800 } });

	test('a video of a series: the episodes column (centered reader), the current one highlighted, the active sentence big under the video', async ({ page }) => {
		await page.route('**/catalog/cards/en/pool.json', (r) => r.fulfill({ json: pool }));
		await page.route('**/catalog/cards/en/all.json', (r) => r.fulfill({ json: pool }));
		await page.goto('/lesson/fs_video');
		await ready(page);
		const side = page.getByTestId('playlist-panel');
		await expect(side).toBeVisible();
		await expect(side.getByRole('heading', { name: 'Demo Series' })).toBeVisible();
		await expect(side).toContainText('3 Videos');
		await expect(page.getByTestId('playlist-position')).toHaveText('2 / 3');
		await expect(page.getByTestId('series-episode')).toHaveText(['1 Episode 1', '2 Episode 2', '3 Episode 3']);
		await expect(page.getByTestId('series-episode').nth(1)).toHaveAttribute('aria-current', 'page');
		await expect(page.getByTestId('series-episode').first()).toHaveAttribute('href', '/lesson/fs_first');
		const w = (await side.boundingBox())!.width;
		expect(w).toBeGreaterThanOrEqual(260);
		expect(w).toBeLessThanOrEqual(350);
		// the reader stays centered in the window, clear of the column, as it is for a lesson without a playlist
		const reader = (await page.locator('article.lesson').boundingBox())!;
		const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
		expect(Math.abs(reader.x + reader.width / 2 - clientWidth / 2)).toBeLessThanOrEqual(3);
		expect(reader.x + reader.width).toBeLessThanOrEqual((await side.boundingBox())!.x);
		// the video opens on Play; then only one sentence shows, large
		await page.getByTestId('play').click();
		await expect(page.locator('#lesson-text p:visible')).toHaveCount(1);
		await settle(page);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});

	test('a lesson outside any series gets no column, and an ai_generated series is ignored', async ({ page }) => {
		await page.route('**/catalog/cards/en/pool.json', (r) => r.fulfill({ json: [card('fs_video', 1, 'ai_generated_1'), card('b', 2, 'ai_generated_1')] }));
		await page.route('**/catalog/cards/en/all.json', (r) => r.fulfill({ json: [card('fs_video', 1, 'ai_generated_1'), card('b', 2, 'ai_generated_1')] }));
		await page.goto('/lesson/fs_video');
		await ready(page);
		await page.waitForTimeout(300);
		await expect(page.getByTestId('playlist-panel')).toHaveCount(0);
	});

	test('a narrow window has no episode list in the page: the Playlist button opens it as a sheet', async ({ page }) => {
		await page.setViewportSize({ width: 800, height: 800 });
		await page.route('**/catalog/cards/en/pool.json', (r) => r.fulfill({ json: pool }));
		await page.route('**/catalog/cards/en/all.json', (r) => r.fulfill({ json: pool }));
		await page.goto('/lesson/fs_video');
		await ready(page);
		const button = page.getByTestId('playlist-toggle');
		await expect(button).toBeVisible();
		await expect(page.getByTestId('playlist-panel')).toHaveCount(0);
		await button.click();
		await expect(page.getByTestId('playlist-panel')).toBeVisible();
		await expect(page.getByTestId('playlist-sheet')).toBeVisible();
	});

	test('text lessons keep the normal layout', async ({ page }) => {
		await page.route('**/catalog/cards/en/pool.json', (r) => r.fulfill({ json: pool }));
		await page.route('**/catalog/cards/en/all.json', (r) => r.fulfill({ json: pool }));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect(page.getByTestId('playlist-panel')).toHaveCount(0);
		await expect(page.locator('html')).not.toHaveAttribute('data-reader-ws', '');
		await expect(page.locator('#lesson-text p:visible')).toHaveCount(3);
	});
});
