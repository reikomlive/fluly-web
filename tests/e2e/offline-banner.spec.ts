import { expect } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const seed = { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana' } } } };

test.describe('online/offline banner', () => {
	test('offline shows a red alert for 5 seconds; coming back shows "Back online" for 2 seconds', async ({ page, context }) => {
		await page.clock.install();
		await seedFake(page, seed);
		await page.goto('/settings');
		await page.waitForLoadState('networkidle');
		await expect(page.getByTestId('net-offline')).toHaveCount(0);
		await context.setOffline(true);
		await expect(page.getByTestId('net-offline')).toHaveText('No internet connection');
		await expect(page.getByRole('alert').filter({ hasText: 'No internet connection' })).toBeVisible();
		await page.clock.runFor(5100);
		await expect(page.getByTestId('net-offline')).toHaveCount(0);
		await context.setOffline(false);
		await expect(page.getByTestId('net-online')).toHaveText('Back online');
		await expect(page.getByRole('status').filter({ hasText: 'Back online' })).toBeVisible();
		await page.clock.runFor(2100);
		await expect(page.getByTestId('net-online')).toHaveCount(0);
	});
	test('coming back online without having gone offline shows nothing; a second drop shows the alert again', async ({ page, context }) => {
		await seedFake(page, seed);
		await page.goto('/settings');
		await page.waitForLoadState('networkidle');
		await page.evaluate(() => window.dispatchEvent(new Event('online')));
		await expect(page.getByTestId('net-online')).toHaveCount(0);
		await context.setOffline(true);
		await expect(page.getByTestId('net-offline')).toBeVisible();
		await context.setOffline(false);
		await expect(page.getByTestId('net-online')).toBeVisible();
		await context.setOffline(true);
		await expect(page.getByTestId('net-offline')).toBeVisible();
		await expect(page.getByTestId('net-online')).toHaveCount(0);
	});
	test('axe: both banners are clean', async ({ page, context }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed);
		await page.goto('/settings');
		await page.waitForLoadState('networkidle');
		const axe = async () => {
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		};
		await context.setOffline(true);
		await expect(page.getByTestId('net-offline')).toBeVisible();
		await axe();
		await context.setOffline(false);
		await expect(page.getByTestId('net-online')).toBeVisible();
		await axe();
	});
});
