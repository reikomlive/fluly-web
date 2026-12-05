import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { ready, test } from './helpers';

test.use({ locale: 'en-US' });
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
const card = (id: string, index: number) => ({
	id, title: `Episode ${index}`, language: 'en', type: 'video', owner: 'x', imageUrl: null, difficulty: 'beginner', genre: 'x',
	seriesId: 's_demo', seriesTitle: 'Demo Series', seriesIndex: index, tags: [], durationSeconds: 60, createdAt: null, createdAtKind: 'missing', mediaKind: 'video'
});
const pool = [card('fs_other', 3), card('fs_video', 2), card('fs_first', 1)];
const routes = async (page: Page) => {
	await page.route('**/catalog/cards/en/pool.json', (r) => r.fulfill({ json: pool }));
	await page.route('**/catalog/cards/en/all.json', (r) => r.fulfill({ json: pool }));
};

test.describe('desktop reader header', () => {
	test.use({ viewport: { width: 1512, height: 900 } });

	test('title and meta share one line with the buttons, exactly one h1, no series line', async ({ page }) => {
		await routes(page);
		await page.goto('/lesson/fs_video');
		await ready(page);
		await expect(page.getByTestId('playlist-panel')).toBeVisible();
		await expect(page.locator('h1')).toHaveCount(1);
		await expect(page.locator('.lesson .eyebrow')).toBeHidden();
		// Level and genre are not in the desktop header; the title (and the language link) sit centred over the text where the buttons allow.
		await expect(page.locator('.lesson .meta .level').first()).toBeHidden();
		const h1 = (await page.locator('h1').boundingBox())!;
		const meta = (await page.locator('.lesson .meta').boundingBox())!;
		const exit = (await page.getByTestId('reader-exit').boundingBox())!;
		const tools = (await page.getByTestId('tools-open').boundingBox())!;
		const centre = (b: { y: number; height: number }) => b.y + b.height / 2;
		for (const b of [h1, meta, tools]) expect(Math.abs(centre(b) - centre(exit))).toBeLessThanOrEqual(4);
		expect(h1.x).toBeGreaterThanOrEqual(exit.x + exit.width);
		expect(meta.x).toBeGreaterThanOrEqual(h1.x + h1.width - 1);
		expect(meta.x + meta.width).toBeLessThanOrEqual(tools.x);
		await expect(page.locator('h1')).toHaveAttribute('title', 'Demo Series: Video Lesson');
		await settle(page);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});

	test('the video widens while playing and returns to the reading column when paused', async ({ page }) => {
		await routes(page);
		await page.goto('/lesson/fs_video');
		await ready(page);
		const media = page.locator('.lesson .media');
		const side = (await page.getByTestId('playlist-panel').boundingBox())!;
		await page.getByTestId('play').click();
		await expect(page.locator('html')).toHaveAttribute('data-reader-playing', '');
		await settle(page);
		const wide = (await media.boundingBox())!;
		const column = (await page.locator('article.lesson').boundingBox())!;
		expect(wide.width).toBeGreaterThan(column.width);
		expect(wide.x + wide.width).toBeLessThanOrEqual(side.x);
		expect(wide.height).toBeLessThanOrEqual(900 * 0.7 + 1);
		const bar = (await page.locator('nav.bar').boundingBox())!;
		const sentence = (await page.locator('#lesson-text p:visible').boundingBox())!;
		expect(sentence.y + sentence.height).toBeLessThanOrEqual(bar.y);
		// The controls bar moves with the video and the sentence: all three share one centre.
		const mid = (b: { x: number; width: number }) => b.x + b.width / 2;
		expect(Math.abs(mid(bar) - mid(wide))).toBeLessThanOrEqual(2);
		expect(Math.abs(mid(sentence) - mid(wide))).toBeLessThanOrEqual(2);
		await page.getByTestId('play').click();
		await expect(page.locator('html')).not.toHaveAttribute('data-reader-playing', '');
		await settle(page);
		const back = (await media.boundingBox())!;
		expect(back.width).toBeLessThan(wide.width);
		expect(back.width).toBeLessThanOrEqual(column.width);
		expect(Math.abs(mid((await page.locator('nav.bar').boundingBox())!) - mid(back))).toBeLessThanOrEqual(2);
	});

	test('"Lesson complete" waits for the last sentence while only the current sentence shows under the video', async ({ page }) => {
		await routes(page);
		await page.goto('/lesson/fs_video');
		await ready(page);
		// With the video hidden the whole text shows and the block sits after it, as before.
		await expect(page.getByTestId('finish')).toBeVisible();
		await page.getByTestId('video-toggle').click();
		await expect(page.locator('.lesson .media[data-media]:not([data-collapsed])')).toHaveCount(1);
		await expect(page.getByTestId('finish')).toBeHidden();
		const next = page.getByRole('button', { name: 'Next sentence' });
		const last = page.locator('#lesson-text p').last();
		for (let i = 0; i < 10 && (await last.getAttribute('aria-current')) !== 'true'; i++) await next.click();
		await expect(last).toHaveAttribute('aria-current', 'true');
		await expect(page.getByTestId('finish')).toBeVisible();
	});

	test('a text lesson has the same single-line header and no video', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect(page.locator('h1')).toHaveCount(1);
		const h1 = (await page.locator('h1').boundingBox())!;
		const exit = (await page.getByTestId('reader-exit').boundingBox())!;
		expect(Math.abs(h1.y + h1.height / 2 - (exit.y + exit.height / 2))).toBeLessThanOrEqual(4);
		await expect(page.locator('.lesson .media')).toHaveCount(0);
	});
});

test.describe('mobile reader header', () => {
	test.use({ viewport: { width: 390, height: 800 } });
	test('the header stays above the text with its series line', async ({ page }) => {
		await routes(page);
		await page.goto('/lesson/fs_video');
		await ready(page);
		await expect(page.locator('h1')).toHaveCount(1);
		await expect(page.locator('.lesson .eyebrow')).toBeVisible();
		// Phones leave level and genre out too, and the title is compact.
		await expect(page.locator('.lesson .meta .level').first()).toBeHidden();
		expect(await page.locator('h1').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeLessThanOrEqual(22);
		const h1 = (await page.locator('h1').boundingBox())!;
		const exit = (await page.getByTestId('reader-exit').boundingBox())!;
		expect(h1.y).toBeGreaterThan(exit.y + exit.height);
	});
});

test.describe('narrow reader toolbar', () => {
	for (const width of [320, 360, 390, 430]) {
		test(`${width}px: the back pill and the buttons do not overlap, axe clean`, async ({ page }) => {
			await page.setViewportSize({ width, height: 800 });
			await routes(page);
			await page.goto('/lesson/fs_video');
			await ready(page);
			const exit = (await page.getByTestId('reader-exit').boundingBox())!;
			const ids = ['speaking-open', 'listening-toggle', 'tools-open', 'sign-in'];
			const boxes: { x: number; width: number; y: number; height: number }[] = [];
			for (const id of ids) boxes.push((await page.getByTestId(id).boundingBox())!);
			expect(Math.min(...boxes.map((b) => b.x))).toBeGreaterThanOrEqual(exit.x + exit.width + 2);
			for (const b of boxes) {
				expect(b.x + b.width).toBeLessThanOrEqual(width);
				expect(b.y).toBeLessThan(exit.y + exit.height);
			}
			// the buttons do not overlap each other either
			const sorted = [...boxes].sort((a, b) => a.x - b.x);
			for (let i = 1; i < sorted.length; i++) expect(sorted[i].x).toBeGreaterThanOrEqual(sorted[i - 1].x + sorted[i - 1].width - 0.5);
			await expect(page.getByRole('button', { name: 'AI practice' })).toBeVisible();
			await settle(page);
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		});
	}
});
