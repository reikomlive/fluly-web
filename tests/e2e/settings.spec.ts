import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { lsJson, ready, seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const seed = (extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, ...extra });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);

test.describe('/settings', () => {
	test('theme, reader theme, font, size, line height and reduced motion are stored under the Flutter keys and applied', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/settings');
		await page.getByTestId('set-theme').selectOption('brandedDark');
		expect(await lsJson(page, 'appThemeStyle')).toBe(3);
		expect(await lsJson(page, 'themeMode')).toBe(2);
		expect(await lsJson(page, 'readerTheme')).toBe(1);
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
		await page.getByTestId('set-reader').selectOption('sepia');
		expect([await lsJson(page, 'readerTheme'), await lsJson(page, 'themeMode'), await lsJson(page, 'appThemeStyle')]).toEqual([2, 1, 0]);
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
		await page.getByTestId('set-size').selectOption('1.5');
		await page.getByTestId('set-font').selectOption('Serif');
		await page.getByTestId('set-line').fill('2');
		await page.getByTestId('set-motion').check();
		expect(await lsJson(page, 'fontScale')).toBe(1.5);
		expect(await lsJson(page, 'fontFamily')).toBe('Serif');
		expect(await lsJson(page, 'lineHeight')).toBe(2);
		expect(await lsJson(page, 'reduceMotion')).toBe(true);
		await expect(page.locator('html')).toHaveAttribute('data-reduce-motion', 'true');
	});

	test('the stored choices style the lesson text (reader theme, size, font, line height)', async ({ page }) => {
		await page.addInitScript(() => {
			const set = (k: string, v: unknown) => localStorage.setItem('flutter.' + k, JSON.stringify(v));
			set('readerTheme', 2); set('appThemeStyle', 0); set('themeMode', 1); set('fontScale', 1.5); set('fontFamily', 'Serif'); set('lineHeight', 2);
		});
		await page.goto('/lesson/fx_story_en');
		await expect(page.locator('html')).toHaveAttribute('data-reader-theme', 'sepia');
		const css = await page.locator('#lesson-text').evaluate((el) => {
			const c = getComputedStyle(el);
			return { size: c.fontSize, line: c.lineHeight, bg: c.backgroundColor, family: c.fontFamily };
		});
		expect(css.size).toBe('30px'); // 1.25rem x 1.5
		expect(css.line).toBe('60px'); // 30px x 2
		expect(css.bg).toBe('rgb(244, 236, 216)'); // sepia
		expect(css.family).toContain('Georgia');
	});

	test('interface language is written to languageCode and applied', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/settings');
		await page.getByTestId('set-locale').selectOption('ar');
		expect(await lsJson(page, 'languageCode')).toBe('ar');
		await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('lang', 'ar'); // restored from the same key on the next visit
	});

	test('sign out returns to the start page', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/settings');
		await page.getByTestId('set-signout').click();
		await expect(page).toHaveURL(/\/$/);
		expect((await page.evaluate(() => localStorage.getItem('fluly_web.signed_in')))).toBeNull();
	});

	test('delete account needs the word DELETE, then deletes the Auth account the way Flutter does and clears local onboarding data', async ({ page }) => {
		await seedFake(page, seed());
		await page.addInitScript(() => {
			if (sessionStorage.getItem('__seeded_onboarding')) return; // once per tab: the navigation after deleting must not re-seed
			sessionStorage.setItem('__seeded_onboarding', '1');
			localStorage.setItem('flutter.onboarding_complete', 'true');
			localStorage.setItem('flutter.onboarding_completed_user_id', '"u1"');
		});
		await page.goto('/settings');
		await page.getByTestId('set-delete').click();
		await expect(page.getByTestId('set-delete-confirm')).toBeDisabled();
		await page.getByTestId('set-delete-input').fill('delete');
		await expect(page.getByTestId('set-delete-confirm')).toBeDisabled(); // case sensitive
		await page.getByTestId('set-delete-input').fill('DELETE');
		await page.getByTestId('set-delete-confirm').click();
		await expect(page).toHaveURL(/\/$/);
		expect(await page.evaluate(() => localStorage.getItem('flutter.onboarding_complete'))).toBeNull();
		expect(await page.evaluate(() => localStorage.getItem('flutter.onboarding_completed_user_id'))).toBeNull();
	});

	test('when Firebase asks for a recent sign-in, the account is kept and the person is told what to do', async ({ page }) => {
		await seedFake(page, seed({ deleteResult: 'requires-recent-login' }));
		await page.goto('/settings');
		await page.getByTestId('set-delete').click();
		await page.getByTestId('set-delete-input').fill('DELETE');
		await page.getByTestId('set-delete-confirm').click();
		await expect(page.getByTestId('set-delete-error')).toContainText('log in again');
		expect((await fake(page)).deletedAccounts).toEqual([]);
		await expect(page.getByTestId('set-signout')).toBeVisible();
	});

	test('learning experience: native language, learning language and correction style update users/{uid} like the app', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/settings');
		await page.getByTestId('set-native').selectOption('de');
		await expect.poll(async () => (await fake(page)).profileUpdates.map((u: any) => u.fields.nativeLanguage).filter(Boolean)).toEqual(['de']);
		await page.getByTestId('set-correction').getByText('Strict', { exact: true }).click();
		await expect.poll(async () => (await fake(page)).profileUpdates.map((u: any) => u.fields.correctionStyle).filter(Boolean)).toEqual(['strict']);
		await page.getByTestId('set-learning').selectOption('es');
		await expect.poll(async () => (await fake(page)).profileUpdates.some((u: any) => u.fields.currentLanguage === 'es')).toBe(true);
	});

	test('support and data: blocked people can be unblocked, a bug report is saved to bug_reports, the export downloads JSON', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, doc: { blockedUsers: ['b1'] } } } }, allUsers: { b1: { displayName: 'Bo' } } });
		await page.goto('/settings');
		await page.getByTestId('set-blocked').click();
		await expect(page.getByTestId('set-blocked-list')).toContainText('Bo');
		await page.getByTestId('set-unblock-b1').click();
		await expect(page.getByTestId('set-blocked-empty')).toBeVisible();
		await expect.poll(async () => (await fake(page)).safetyWrites).toEqual([{ kind: 'unblock', me: 'u1', target: 'b1' }]);
		await page.getByTestId('set-blocked-list-x').click();

		await page.getByTestId('set-bug').click();
		await page.getByTestId('set-bug-title').fill('Audio stops');
		await page.getByTestId('set-bug-desc').fill('It stops after a minute.');
		await page.getByTestId('set-bug-severity').selectOption('high');
		await page.getByTestId('set-bug-send').click();
		await expect(page.getByTestId('set-bug-message')).toHaveText('Thank you! Report sent.');
		expect((await fake(page)).bugReports).toEqual([{ title: 'Audio stops', description: 'It stops after a minute.', severity: 'high', userId: 'u1', userEmail: 'a@b.c', status: 'open' }]);
		await page.getByTestId('set-bug-dialog-x').click();

		const download = page.waitForEvent('download');
		await page.getByTestId('set-export').click();
		const file = await download;
		expect(file.suggestedFilename()).toBe('fluly_export.json');
	});

	test('accessibility: axe finds no WCAG A/AA violations on /settings', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed());
		await page.goto('/settings');
		await expect(page.getByTestId('set-theme')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
void ready;
