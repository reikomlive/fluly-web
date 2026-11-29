import { expect } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US', viewport: { width: 390, height: 800 } });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const signed = { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } };
const ARABIC = /[؀-ۿ]/;

const SCREENS: Array<{ path: string; signedIn: boolean; ready: string }> = [
	{ path: '/settings', signedIn: true, ready: '[data-testid="set-theme"]' },
	{ path: '/premium', signedIn: true, ready: '[data-testid="pm-status"]' },
	{ path: '/progress', signedIn: true, ready: '[data-testid="pg-level"]' },
	{ path: '/vocabulary', signedIn: true, ready: '[data-testid="stat-total"]' },
	{ path: '/placement-test?lang=es&level=A1', signedIn: true, ready: '[data-testid="pt-unavailable"]' },
	{ path: '/playlist/nothing', signedIn: true, ready: '[data-testid="pl-missing"]' },
	{ path: '/edit_profile', signedIn: true, ready: 'form' },
	{ path: '/profile', signedIn: true, ready: 'main h1' },
	{ path: '/home', signedIn: true, ready: 'main h1' },
	{ path: '/login', signedIn: false, ready: 'main h1' },
	{ path: '/placement-test?lang=es', signedIn: false, ready: '[data-testid="pt-guest"]' }
];

test.describe('Arabic UI: right to left on every app screen', () => {
	for (const s of SCREENS) {
		test(`${s.path}`, async ({ page }) => {
			await seedFake(page, s.signedIn ? signed : { sessionUid: null, users: {} });
			await page.addInitScript(() => {
				localStorage.setItem('flutter.languageCode', '"ar"');
				localStorage.setItem('flutter.guest_language_code', '"fr"');
			});
			await page.goto(s.path);
			await expect(page.locator(s.ready).first()).toBeVisible();
			await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
			await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
			// translated: some Arabic text is on the screen (Arabic digits or words from the overlay or shared files)
			await expect.poll(async () => ARABIC.test(await page.locator('main').innerText())).toBe(true);
			// nothing pushes the page sideways in a right to left layout
			const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
			expect(overflow).toBeLessThanOrEqual(1);
			// text starts at the right edge of its container (logical properties, not left-aligned boxes)
			const align = await page.locator('main h1, main h2').first().evaluate((el) => getComputedStyle(el).direction);
			expect(align).toBe('rtl');
		});
	}

	test('the lesson page controls and the completion panel are Arabic and right to left', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.languageCode', '"ar"'));
		await page.goto('/lesson/fx_story_en');
		// the first interaction loads the reader (focusing the text counts)
		await expect(async () => {
			await page.locator('#lesson-text').focus();
			await page.getByTestId('finish').waitFor({ timeout: 2500 });
		}).toPass({ timeout: 25_000 });
		await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
		expect(ARABIC.test(await page.getByTestId('finish').innerText())).toBe(true);
		await expect(page.locator('article')).toHaveAttribute('dir', 'ltr'); // the lesson text keeps the lesson language's direction
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
	});
});
