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

test.describe('long lesson titles', () => {
	test('show two lines; the chevron opens the full title and closes it again; short titles have no chevron', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/lesson/fs_long_title');
		const h1 = page.locator('h1');
		await expect(h1).toContainText('far past two lines'); // the whole title stays in the page
		const lineHeight = await h1.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2);
		expect((await h1.boundingBox())!.height).toBeLessThanOrEqual(lineHeight * 2 + 2);
		const toggle = page.getByTestId('title-toggle');
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-expanded', 'true');
		expect((await h1.boundingBox())!.height).toBeGreaterThan(lineHeight * 3);
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await expect(page.getByTestId('title-toggle')).toHaveCount(0);
	});
});

test('primary buttons stay purple with white text on hover (they used to turn white)', async ({ page }) => {
	await seedFake(page, { sessionUid: null, users: {} });
	await page.goto('/lesson/fx_audio_en');
	await ready(page);
	const play = page.getByTestId('play');
	await play.hover();
	const style = await play.evaluate((el) => {
		const cs = getComputedStyle(el);
		return { color: cs.color, image: cs.backgroundImage, bg: cs.backgroundColor };
	});
	expect(style.color).toBe('rgb(255, 255, 255)');
	expect(style.image).toContain('gradient');
});
