import { expect } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };

test('signed in: an old link to a post goes on to the in-app feed (query kept)', async ({ page }) => {
	await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
	await page.goto('/community?post=p1');
	await expect(page).toHaveURL(/\/community\/feed\?post=p1$/);
});
test('signed in: the Groups tab (/community) shows the WhatsApp groups', async ({ page }) => {
	await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
	await page.addInitScript(() => localStorage.setItem('fluly_web.signed_in', '1'));
	await page.goto('/community');
	await expect(page).toHaveURL(/\/community$/);
	await expect(page.locator('.community-card').first()).toBeVisible();
});
test('guests stay on the marketing page, which loads no framework script', async ({ page }) => {
	await seedFake(page, { sessionUid: null, users: {} });
	const scripts: string[] = [];
	page.on('request', (r) => r.resourceType() === 'script' && scripts.push(r.url()));
	await page.goto('/community');
	await expect(page).toHaveURL(/\/community$/);
	await expect(page.getByRole('heading', { level: 1 })).toContainText('WhatsApp');
	expect(scripts.filter((u) => u.includes('/_app/'))).toEqual([]);
});
