import { expect } from '@playwright/test';
import { ready, seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

test.describe('reading mode', () => {
	test('a lesson has no site header and no Learn navigation, only the way back; app screens keep both', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"en"'));
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.mouse.move(200, 200);
		await page.mouse.wheel(0, 200);
		await expect(page.getByTestId('reader-exit')).toBeVisible();
		await expect(page.locator('header.site-header, [data-testid^="tab-"]')).toHaveCount(0);
		await page.getByTestId('reader-exit').click();
		await expect(page).toHaveURL(/\/home$/); // opened directly: Back goes Home
		await expect(page.getByTestId('tab-home')).toBeVisible();
		await expect(page.getByTestId('reader-exit')).toHaveCount(0);
	});

	test('Back returns to the screen the lesson was opened from', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/library');
		await page.getByTestId('lesson-card').first().click();
		await expect(page).toHaveURL(/\/lesson\//);
		await page.getByTestId('reader-exit').click();
		await expect(page).toHaveURL(/\/library$/);
	});

	test('the control bar floats at the width of the reading column, on desktop and phone', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		for (const [w, h] of [[1280, 860], [390, 844]] as const) {
			await page.setViewportSize({ width: w, height: h });
			await page.goto('/lesson/fx_audio_en');
			await ready(page);
			const bar = (await page.getByTestId('lesson-bar').boundingBox())!;
			const text = (await page.locator('article.lesson').boundingBox())!;
			expect(Math.abs(bar.width - Math.min(text.width, w - 16))).toBeLessThan(2);
			expect(Math.abs(bar.x - (text.x + (text.width - bar.width) / 2))).toBeLessThan(2);
			expect(h - (bar.y + bar.height)).toBeGreaterThanOrEqual(10); // floats above the bottom edge
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		}
	});
});
