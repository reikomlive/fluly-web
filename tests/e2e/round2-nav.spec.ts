import { expect } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const profile = { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c', topics: [], isPremium: false };

test.describe('Journey is reachable', () => {
	test('the Learn navigation has a Journey tab that opens /journey and is marked current', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/home');
		await expect(page.getByTestId('tab-journey')).toHaveAttribute('href', '/journey');
		await page.getByTestId('tab-journey').click();
		await expect(page).toHaveURL(/\/journey$/);
		await expect(page.getByTestId('tab-journey')).toHaveAttribute('aria-current', 'page');
	});

	test('no page says that something is only in the Fluly app when the web has it', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, userDocs: { u2: { displayName: 'Bruno' } } });
		await page.goto('/progress');
		await expect(page.getByText('are in the Fluly app')).toHaveCount(0);
		await page.goto('/profile/u2');
		await expect(page.getByText('available in the Fluly app')).toHaveCount(0);
	});
});
