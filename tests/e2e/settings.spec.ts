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
			return { size: c.fontSize, line: c.lineHeight, text: c.color, family: c.fontFamily, page: getComputedStyle(document.body).backgroundColor, token: getComputedStyle(document.documentElement).getPropertyValue('--c-bg').trim() };
		});
		expect(css.size).toBe('30px'); // 1.25rem x 1.5
		expect(css.line).toBe('60px'); // 30px x 2
		// The reader theme now paints the whole page (the body), not only the text element: the sepia page with dark brown text.
		expect(css.token).toBe('#f4ecd8');
		expect(css.page).toBe('rgb(244, 236, 216)'); // sepia
		expect(css.text).toBe('rgb(59, 47, 30)'); // #3b2f1e on sepia: AA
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

	test('push alerts: turning on asks permission, registers this browser, writes notificationsEnabled and shows the daily reminder', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/settings');
		const sw = page.getByTestId('set-push');
		await expect(sw).toHaveAttribute('role', 'switch');
		await expect(sw).toBeEnabled();
		await expect(page.getByTestId('set-reminder')).toHaveCount(0);
		await sw.check();
		await expect.poll(async () => (await fake(page)).profileUpdates).toEqual([{ uid: 'u1', fields: { notificationsEnabled: true } }]);
		expect((await fake(page)).push).toMatchObject({ permission: 'granted', registered: ['fake-fcm-token'], prompts: 1 });
		expect(await page.evaluate(() => localStorage.getItem('flutter.push_opt_in_asked_u1'))).toBe('true');
		await expect(page.getByTestId('set-reminder')).toBeChecked(); // default on
		await expect(page.getByTestId('set-reminder-text')).toHaveText(/^Every day at 7\s?PM\. Tap to change\.$/);
		await expect(page.getByTestId('set-reminder-hour')).toHaveValue('19');
		await page.getByTestId('set-reminder-hour').selectOption('8');
		await expect(page.getByTestId('set-reminder-text')).toHaveText(/at 8\s?AM/);
		await page.getByTestId('set-reminder').uncheck();
		await expect(page.getByTestId('set-reminder-text')).toHaveText('Off');
		await expect(page.getByTestId('set-reminder-hour')).toHaveCount(0);
		await expect.poll(async () => (await fake(page)).profileUpdates.slice(1)).toEqual([
			{ uid: 'u1', fields: { streakReminderHour: 8 } },
			{ uid: 'u1', fields: { streakRemindersEnabled: false } }
		]);
		await sw.uncheck();
		await expect.poll(async () => (await fake(page)).push).toMatchObject({ removed: ['fake-fcm-token'], deleted: 1 });
		expect((await fake(page)).profileUpdates.at(-1)).toEqual({ uid: 'u1', fields: { notificationsEnabled: false } });
		await expect(page.getByTestId('set-reminder')).toHaveCount(0);
	});

	test('push alerts: a blocked permission keeps the switch off and says what to do', async ({ page }) => {
		await seedFake(page, seed({ pushPermission: 'denied' }));
		await page.goto('/settings');
		await page.getByTestId('set-push').check();
		await expect(page.getByTestId('toast')).toHaveText('Allow notifications for this app in your device settings, then try again.');
		await expect(page.getByTestId('set-push')).not.toBeChecked();
		expect((await fake(page)).profileUpdates).toEqual([]);
		expect((await fake(page)).push.registered).toEqual([]);
	});

	test('push alerts: a failed registration keeps the switch off', async ({ page }) => {
		await seedFake(page, seed({ pushRegisterFail: true }));
		await page.goto('/settings');
		await page.getByTestId('set-push').check();
		await expect(page.getByTestId('toast')).toHaveText('Could not enable notifications in this browser.');
		await expect(page.getByTestId('set-push')).not.toBeChecked();
		expect((await fake(page)).profileUpdates).toEqual([]);
	});

	test('push alerts: an unsupported browser disables the switch with an explanation', async ({ page }) => {
		await seedFake(page, seed({ pushSupported: false }));
		await page.goto('/settings');
		await expect(page.getByTestId('set-push')).toBeDisabled();
		await expect(page.getByTestId('set-push-row')).toContainText('Notifications are not available in this browser.');
	});

	test('the reminder settings come from the profile', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, doc: { notificationsEnabled: true, streakRemindersEnabled: false, streakReminderHour: 6 } } } } });
		await page.goto('/settings');
		await expect(page.getByTestId('set-push')).toBeChecked();
		await expect(page.getByTestId('set-reminder')).not.toBeChecked();
		await page.getByTestId('set-reminder').check();
		await expect(page.getByTestId('set-reminder-text')).toHaveText(/at 6\s?AM/);
		await expect.poll(async () => (await fake(page)).profileUpdates).toEqual([{ uid: 'u1', fields: { streakRemindersEnabled: true } }]);
	});

	test('sign out removes this browser from push first', async ({ page }) => {
		await seedFake(page, seed({ pushPermission: 'granted' }));
		await page.goto('/settings');
		await expect(page.getByTestId('set-push')).toBeVisible();
		// sign out reloads the start page and with it the fake: keep what the fake recorded
		await page.evaluate(() => addEventListener('pagehide', () => sessionStorage.setItem('push-at-exit', JSON.stringify((window as any).__flulyFake.push))));
		await page.getByTestId('set-signout').click();
		await expect(page).toHaveURL(/\/$/);
		expect(JSON.parse((await page.evaluate(() => sessionStorage.getItem('push-at-exit'))) ?? '{}')).toMatchObject({ removed: ['fake-fcm-token'], deleted: 1 });
	});

	test('usage analytics: the switch uses the app\'s consent key and saves the choice to analyticsPreferences/{uid}', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/settings');
		const sw = page.getByTestId('set-analytics');
		await expect(sw).toBeChecked();
		await expect(page.getByTestId('set-analytics-row')).toContainText('Share app and learning activity to help improve Fluly');
		await sw.click();
		await expect(sw).not.toBeChecked();
		await expect.poll(() => lsJson(page, 'fluly_product_analytics_enabled')).toBe(false);
		await expect.poll(async () => (await fake(page)).analyticsPreferenceWrites.map((w: any) => [w.uid, w.data.enabled])).toEqual([['u1', false]]);
		await page.reload();
		await expect(page.getByTestId('set-analytics')).not.toBeChecked();
	});

	test('accessibility: axe finds no WCAG A/AA violations on /settings', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, doc: { notificationsEnabled: true } } } } });
		await page.goto('/settings');
		await expect(page.getByTestId('set-theme')).toBeVisible();
		await expect(page.getByTestId('set-reminder')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
		await page.waitForTimeout(300);
		const d = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(d.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});

	test('Clear Lesson Cache confirms, removes the lesson and catalog caches, keeps the core precache, offline audio, settings and sign-in, and says so', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/settings');
		await page.getByTestId('set-size').selectOption('1.5');
		await page.evaluate(async () => {
			for (const n of ['fluly-sk-core-v1', 'fluly-sk-lessons-v1', 'fluly-sk-catalog-v1', 'fluly-sk-lessons-v0', 'other-cache']) await (await caches.open(n)).put(`/x/${n}`, new Response('x'));
			await new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('fluly_offline_audio_v1', 1);
				open.onupgradeneeded = () => open.result.createObjectStore('audio');
				open.onsuccess = () => {
					const tx = open.result.transaction('audio', 'readwrite');
					tx.objectStore('audio').put(new Blob(['mp3']), 'keep-me');
					tx.oncomplete = () => (open.result.close(), resolve());
					tx.onerror = () => reject(tx.error);
				};
			});
			localStorage.setItem('flutter.offline_audio_web_manifest_v1', '"manifest"');
		});
		await page.getByTestId('set-clear-cache').click();
		const dialog = page.getByTestId('set-cache-dialog');
		await expect(dialog).toBeVisible();
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(page.getByTestId('set-clear-cache')).toBeFocused();
		expect(await page.evaluate(() => caches.keys().then((k) => k.length))).toBe(5); // cancel clears nothing
		await page.getByTestId('set-clear-cache').click();
		await page.getByTestId('set-cache-confirm').click();
		await expect(page.getByTestId('toast')).toHaveText('Cache cleared. Lessons will reload fresh.');
		await expect(dialog).toBeHidden();
		expect((await page.evaluate(() => caches.keys())).sort()).toEqual(['fluly-sk-core-v1', 'other-cache']);
		expect(await page.evaluate(() => new Promise((resolve) => { const o = indexedDB.open('fluly_offline_audio_v1', 1); o.onsuccess = () => { const g = o.result.transaction('audio').objectStore('audio').get('keep-me'); g.onsuccess = () => resolve(g.result instanceof Blob); }; }))).toBe(true);
		expect(await lsJson(page, 'fontScale')).toBe(1.5);
		expect(await page.evaluate(() => localStorage.getItem('flutter.offline_audio_web_manifest_v1'))).toBe('"manifest"');
		await expect(page.getByTestId('set-delete')).toBeVisible(); // still signed in
		expect((await fake(page)).profileUpdates ?? []).toEqual([]);
	});
});

test.describe('push opt-in on the home (PushOptInService.onHomeOpened)', () => {
	test('asks once after 3 s: Turn on registers the browser and sets notificationsEnabled', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/home');
		const dlg = page.getByTestId('push-prompt');
		await expect(dlg).toBeVisible({ timeout: 10_000 });
		await expect(dlg).toContainText('Stay on track');
		await expect(dlg).toContainText('Get push alerts for messages from people you chat with and new episodes from shows you follow.');
		await page.getByTestId('push-turn-on').click();
		await expect.poll(async () => (await fake(page)).profileUpdates.filter((u: any) => 'notificationsEnabled' in u.fields)).toEqual([{ uid: 'u1', fields: { notificationsEnabled: true } }]);
		expect((await fake(page)).push.registered).toEqual(['fake-fcm-token']);
		await page.reload();
		await page.waitForTimeout(4500);
		await expect(dlg).toHaveCount(0); // asked on this device already
	});

	test('Not now sets the asked flag and changes nothing else', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/home');
		await page.getByTestId('push-not-now').click({ timeout: 10_000 });
		expect(await page.evaluate(() => localStorage.getItem('flutter.push_opt_in_asked_u1'))).toBe('true');
		expect((await fake(page)).push).toMatchObject({ registered: [], prompts: 0 });
		expect((await fake(page)).profileUpdates.filter((u: any) => 'notificationsEnabled' in u.fields)).toEqual([]);
	});

	test('a person who has push on gets the token refreshed silently, no dialog', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', pushPermission: 'granted', users: { u1: { email: 'a@b.c', profile: { ...profile, doc: { notificationsEnabled: true } } } } });
		await page.goto('/home');
		await expect.poll(async () => (await fake(page))?.push.registered).toEqual(['fake-fcm-token']);
		await page.waitForTimeout(4000);
		await expect(page.getByTestId('push-prompt')).toHaveCount(0);
	});

	test('no dialog when the browser cannot do push', async ({ page }) => {
		await seedFake(page, seed({ pushSupported: false }));
		await page.goto('/home');
		await page.waitForTimeout(4000);
		await expect(page.getByTestId('push-prompt')).toHaveCount(0);
	});
});
void ready;
