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

test('the nav bar is the same colour on the website and in Learn', async ({ page }) => {
	const navBg = () => page.evaluate(() => getComputedStyle(document.querySelector('.site-header')!).backgroundColor);
	await page.goto('/');
	const site = await navBg();
	await page.goto('/home');
	await page.locator('.site-header').waitFor();
	expect(await navBg()).toBe(site);
	expect(site).toBe('rgb(30, 27, 75)');
});

for (const [style, colour] of [['3', 'rgb(17, 16, 42)'], ['1', 'rgb(24, 24, 24)']] as const) {
	test(`a dark theme (${style}) darkens the nav bar on the website and in Learn`, async ({ page }) => {
		await page.addInitScript((s) => localStorage.setItem('flutter.appThemeStyle', s), style);
		const navBg = () => page.evaluate(() => getComputedStyle(document.querySelector('.site-header')!).backgroundColor);
		await page.goto('/');
		expect(await navBg()).toBe(colour);
		await page.goto('/home');
		await page.locator('.site-header').waitFor();
		expect(await navBg()).toBe(colour);
	});
}
