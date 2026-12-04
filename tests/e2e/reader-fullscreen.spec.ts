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
