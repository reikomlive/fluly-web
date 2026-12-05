import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { ready, test } from './helpers';

test.use({ locale: 'en-US' });
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

test.describe('fullscreen subtitles and the Captions switch', () => {
	test('the bar button fills the page with the video and shows the active sentence as the caption; Escape leaves and restores focus', async ({ page }) => {
		await page.goto('/lesson/fs_video');
		await ready(page);
		const btn = page.getByTestId('fullscreen-toggle');
		await btn.click();
		await expect(page.locator('html')).toHaveAttribute('data-reader-fs', '');
		await expect(btn).toHaveAttribute('aria-pressed', 'true');
		const media = await page.locator('.lesson .media').boundingBox();
		const vp = page.viewportSize()!;
		expect(media).toMatchObject({ x: 0, y: 0, width: vp.width, height: vp.height });
		// playback starts; one active sentence is the caption, the others are hidden
		await expect(page.locator('#lesson-text p[aria-current="true"]')).toBeVisible();
		await expect(page.locator('#lesson-text p:visible')).toHaveCount(1);
		await settle(page);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.keyboard.press('Escape');
		await expect(page.locator('html')).not.toHaveAttribute('data-reader-fs', '');
		await expect(btn).toBeFocused();
	});

	test('Captions off hides the caption in fullscreen, and the choice is kept', async ({ page }) => {
		await page.goto('/lesson/fs_video');
		await ready(page);
		await page.getByTestId('tools-open').click();
		const sw = page.getByTestId('tools-captions');
		await expect(sw).toBeChecked();
		await sw.uncheck();
		await page.keyboard.press('Escape');
		await page.getByTestId('fullscreen-toggle').click();
		await expect(page.locator('#lesson-text')).toBeHidden();
		await page.reload();
		await ready(page);
		await page.getByTestId('tools-open').click();
		await expect(page.getByTestId('tools-captions')).not.toBeChecked();
	});

	test('no fullscreen button for text lessons, and no Captions switch', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect(page.getByTestId('fullscreen-toggle')).toHaveCount(0);
		await page.getByTestId('tools-open').click();
		await expect(page.getByTestId('tools-captions')).toHaveCount(0);
	});
});

test.describe('real browser fullscreen', () => {
	/** A stand-in for the Fullscreen API: records the calls and keeps document.fullscreenElement like a browser does. */
	const stub = (page: Page, refuse = false) =>
		page.addInitScript((refused) => {
			const w = window as unknown as { __fs: { requests: unknown[]; exits: number } };
			w.__fs = { requests: [], exits: 0 };
			let current: Element | null = null;
			Object.defineProperty(document, 'fullscreenElement', { get: () => current, configurable: true });
			Element.prototype.requestFullscreen = function (this: Element, opts?: FullscreenOptions) {
				w.__fs.requests.push({ tag: this.tagName, navigationUI: opts?.navigationUI });
				if (refused) return Promise.reject(new TypeError('Permissions check failed'));
				current = this;
				document.dispatchEvent(new Event('fullscreenchange'));
				return Promise.resolve();
			};
			document.exitFullscreen = () => {
				w.__fs.exits++;
				current = null;
				document.dispatchEvent(new Event('fullscreenchange'));
				return Promise.resolve();
			};
		}, refuse);

	test('the toggle asks the browser for real fullscreen on the page, and toggling off exits it', async ({ page }) => {
		await stub(page);
		await page.goto('/lesson/fs_video');
		await ready(page);
		const btn = page.getByTestId('fullscreen-toggle');
		await btn.click();
		await expect(page.locator('html')).toHaveAttribute('data-reader-fs', '');
		expect(await page.evaluate(() => (window as any).__fs.requests)).toEqual([{ tag: 'HTML', navigationUI: 'hide' }]);
		await btn.click();
		await expect(page.locator('html')).not.toHaveAttribute('data-reader-fs', '');
		expect(await page.evaluate(() => (window as any).__fs.exits)).toBe(1);
	});

	test('leaving fullscreen from the browser (Esc, its own UI) turns the layout and the button off', async ({ page }) => {
		await stub(page);
		await page.goto('/lesson/fs_video');
		await ready(page);
		const btn = page.getByTestId('fullscreen-toggle');
		await btn.click();
		await expect(btn).toHaveAttribute('aria-pressed', 'true');
		await page.evaluate(() => {
			(Object.getOwnPropertyDescriptor(document, 'fullscreenElement') as any).get = undefined;
			Object.defineProperty(document, 'fullscreenElement', { get: () => null, configurable: true });
			document.dispatchEvent(new Event('fullscreenchange'));
		});
		await expect(btn).toHaveAttribute('aria-pressed', 'false');
		await expect(page.locator('html')).not.toHaveAttribute('data-reader-fs', '');
	});

	test('a refused request keeps the in-page fullscreen, without errors', async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await stub(page, true);
		await page.goto('/lesson/fs_video');
		await ready(page);
		const btn = page.getByTestId('fullscreen-toggle');
		await btn.click();
		await page.waitForTimeout(200);
		await expect(page.locator('html')).toHaveAttribute('data-reader-fs', '');
		await expect(btn).toHaveAttribute('aria-pressed', 'true');
		expect(errors).toEqual([]);
	});

	test('no Fullscreen API at all (iPhone Safari): the in-page fullscreen works', async ({ page }) => {
		await page.addInitScript(() => {
			(Element.prototype as any).requestFullscreen = undefined;
			(Element.prototype as any).webkitRequestFullscreen = undefined;
		});
		await page.goto('/lesson/fs_video');
		await ready(page);
		await page.getByTestId('fullscreen-toggle').click();
		await expect(page.locator('html')).toHaveAttribute('data-reader-fs', '');
	});
});
