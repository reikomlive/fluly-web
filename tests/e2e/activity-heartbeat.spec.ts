import { expect, type Page } from '@playwright/test';
import { test, seedFake } from './helpers';

test.use({ locale: 'en-US' });
const base = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const signedIn = { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...base, doc: {} } } } };
const beats = (page: Page) =>
	page.evaluate(() => ((window as any).__flulyFake?.activityBeats ?? []) as Array<{ uid: string; write: { user: Record<string, unknown>; dayId: string; day: Record<string, unknown> } }>);
const T0 = new Date('2026-12-04T10:00:00');

test.describe('activity heartbeat (ActivityHeartbeat)', () => {
	test('a signed-in visit writes both documents once; a second visit within 15 minutes writes nothing', async ({ page }) => {
		await seedFake(page, signedIn);
		await page.clock.install({ time: T0 });
		await page.goto('/home');
		await page.clock.runFor(6000);
		await expect.poll(async () => (await beats(page)).length).toBe(1);
		const [b] = await beats(page);
		expect(b.uid).toBe('u1');
		expect(b.write.dayId).toBe('2026-12-04');
		expect(b.write.day).toEqual({ date: '2026-12-04', tzOffsetMinutes: expect.any(Number) });
		expect(b.write.user).toMatchObject({ appLocale: 'en', tzOffsetMinutes: b.write.day.tzOffsetMinutes });
		expect(await page.evaluate(() => localStorage.getItem('flutter.activity_heartbeat_last'))).toMatch(/^"\d+\|u1"$/);

		// Same browser, a new page load 5 minutes later: throttled by the shared preference.
		await page.clock.setFixedTime(new Date(T0.getTime() + 5 * 60_000));
		await page.reload();
		await page.clock.runFor(6000);
		await page.waitForTimeout(500);
		expect(await beats(page)).toEqual([]);
	});

	test('the tab becoming visible after 15 minutes writes again, sooner does not', async ({ page }) => {
		await seedFake(page, signedIn);
		await page.clock.install({ time: T0 });
		await page.goto('/home');
		await page.clock.runFor(6000);
		await expect.poll(async () => (await beats(page)).length).toBe(1);
		const show = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await page.clock.setFixedTime(new Date(T0.getTime() + 14 * 60_000));
		await show();
		await page.waitForTimeout(300);
		expect((await beats(page)).length).toBe(1);
		await page.clock.setFixedTime(new Date(T0.getTime() + 16 * 60_000));
		await show();
		await expect.poll(async () => (await beats(page)).length).toBe(2);
	});

	test('guests write nothing', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.clock.install({ time: T0 });
		await page.goto('/home');
		await page.clock.runFor(6000);
		await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
		await page.waitForTimeout(500);
		expect(await beats(page)).toEqual([]);
	});
});
