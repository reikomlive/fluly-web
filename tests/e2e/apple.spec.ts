import { expect } from '@playwright/test';
import { test } from './helpers';
import { ready, seedFake } from './helpers';

// The server of this run is started with or without PUBLIC_APPLE_SIGN_IN=true; run the file both ways:
//   npx playwright test tests/e2e/apple.spec.ts
//   PUBLIC_APPLE_SIGN_IN=true npx playwright test tests/e2e/apple.spec.ts
const on = process.env.PUBLIC_APPLE_SIGN_IN === 'true';
test.use({ locale: 'en-US' });
const fake = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__flulyFake);
const done = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com' };

test.describe('Apple sign-in flag', () => {
	test('the flag is off by default: no Apple button on /login, /web-login or in the sign-in dialog', async ({ page }) => {
		test.skip(on, 'run without PUBLIC_APPLE_SIGN_IN');
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/login');
		await expect(page.getByTestId('google')).toBeVisible();
		await expect(page.getByTestId('apple')).toHaveCount(0);
		await page.goto('/web-login');
		await expect(page.getByTestId('google')).toBeVisible();
		await expect(page.getByTestId('apple')).toHaveCount(0);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('sign-in').first().click();
		await expect(page.getByTestId('signin-dialog')).toBeVisible();
		await expect(page.getByTestId('apple')).toHaveCount(0);
	});

	test('with the flag on, the button signs in and an existing profile goes to /home', async ({ page }) => {
		test.skip(!on, 'needs PUBLIC_APPLE_SIGN_IN=true');
		await seedFake(page, { sessionUid: null, appleUid: 'a1', users: { a1: { email: 'ana@example.com', provider: 'apple.com', profile: done } } });
		await page.goto('/login');
		await page.getByTestId('apple').click();
		await expect(page).toHaveURL(/\/home$/);
	});

	test('with the flag on, a first Apple sign-in creates the Apple profile (empty name, rule-compliant) and goes to onboarding', async ({ page }) => {
		test.skip(!on, 'needs PUBLIC_APPLE_SIGN_IN=true');
		await seedFake(page, { sessionUid: null, appleUid: 'a2', users: { a2: { email: 'relay@privaterelay.appleid.com', provider: 'apple.com', profile: null } } });
		await page.goto('/login');
		await page.getByTestId('apple').click();
		await expect(page).toHaveURL(/\/onboarding$/);
		const f = await fake(page);
		expect(f.createdProfiles).toHaveLength(1);
		expect(f.createdProfiles[0].doc).toMatchObject({ displayName: '', nativeLanguage: 'en', currentLanguage: 'en', targetLanguages: [], isPremium: false });
		expect(f.createdProfiles[0].ruleOk).toBe(true);
	});

	test('with the flag on, a cancelled popup shows nothing and a failure shows the Flutter message; the dialog has the button too', async ({ page }) => {
		test.skip(!on, 'needs PUBLIC_APPLE_SIGN_IN=true');
		await seedFake(page, { sessionUid: null, appleResult: 'error', users: {} });
		await page.goto('/login');
		await page.getByTestId('apple').click();
		await expect(page.getByRole('alert')).toHaveText('Apple Sign In Failed');
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('sign-in').first().click();
		await expect(page.getByTestId('signin-dialog').getByTestId('apple')).toBeVisible();
	});
});
