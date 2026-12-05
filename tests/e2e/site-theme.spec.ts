import { expect, test } from '@playwright/test';

// The public pages follow the app theme from Settings, and light is the default (even when the system is dark).
const bg = (page: import('@playwright/test').Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test('light by default, even with a dark system setting', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto('/');
	expect(await bg(page)).toBe('rgb(246, 245, 255)');
	await page.goto('/home');
	expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('light');
});

test('a dark theme chosen in Settings turns the landing page dark', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('flutter.appThemeStyle', '3'));
	await page.goto('/');
	expect(await bg(page)).toBe('rgb(30, 27, 75)');
	await page.goto('/pricing');
	expect(await bg(page)).toBe('rgb(30, 27, 75)');
});

test('switching back to a light theme turns the landing page light', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('flutter.appThemeStyle', '0'));
	await page.goto('/blog');
	expect(await bg(page)).toBe('rgb(246, 245, 255)');
});

// In Learn the header and the tab row are one bar in the theme's own background (the website's header keeps its brand colours).
test('the nav bar in Learn is the theme background, the same as the tab row (light default)', async ({ page }) => {
	const bgOf = (sel: string) => page.evaluate((q) => getComputedStyle(document.querySelector(q)!).backgroundColor, sel);
	await page.goto('/home');
	await page.locator('.site-header').waitFor();
	await page.locator('nav.learn-nav').waitFor();
	expect(await bgOf('.site-header')).toBe('rgb(246, 245, 255)');
	expect(await bgOf('nav.learn-nav')).toBe('rgb(246, 245, 255)');
});

for (const [style, site, learn] of [['3', 'rgb(30, 27, 75)', 'rgb(30, 27, 75)'], ['1', 'rgb(30, 27, 75)', 'rgb(16, 16, 16)']] as const) {
	test(`a dark theme (${style}): the website nav bar is the page's own dark background; in Learn it matches the tab row`, async ({ page }) => {
		await page.addInitScript((s) => localStorage.setItem('flutter.appThemeStyle', s), style);
		const bgOf = (q: string) => page.evaluate((sel) => getComputedStyle(document.querySelector(sel)!).backgroundColor, q);
		await page.goto('/');
		expect(await bgOf('.site-header')).toBe(site);
		expect(await bgOf('body')).toBe(site);
		await page.goto('/home');
		await page.locator('nav.learn-nav').waitFor();
		expect(await bgOf('.site-header')).toBe(learn);
		expect(await bgOf('nav.learn-nav')).toBe(learn);
	});
}
