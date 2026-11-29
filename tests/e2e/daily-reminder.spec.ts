import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const base = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const seedWith = (doc: Record<string, unknown>) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...base, doc } } } });
const events = (page: Page) => page.evaluate(() => (window as any).__flulyFake.reminderEvents as Array<{ id: string; data: Record<string, unknown> }>);

test.describe('daily streak reminder (StreakTracker.showDailyReminder)', () => {
	test('a person who has not practiced today sees the banner, Practice Now logs the open and shows the hint', async ({ page }) => {
		await seedFake(page, seedWith({}));
		await page.goto('/home');
		await expect(page.getByTestId('daily-reminder')).toBeVisible();
		await expect(page.getByTestId('rem-title')).toHaveText('Ready for a short practice today?');
		await expect(page.getByTestId('daily-reminder')).toContainText('Your day ends in');
		await expect.poll(async () => (await events(page)).map((e) => e.id.replace(/\d{4}-\d{2}-\d{2}/, 'D'))).toEqual(['reminder_sent_D_1']);
		await page.getByTestId('rem-practice').click();
		await expect(page.getByTestId('daily-reminder')).toHaveCount(0);
		await expect(page.getByTestId('rem-hint')).toHaveText('Choose a short lesson');
		await expect.poll(async () => (await events(page)).map((e) => e.data.eventType)).toEqual(['streak_reminder_sent', 'streak_reminder_opened']);
		const sent = (await events(page))[0].data;
		expect(sent.ordinal).toBe(1);
		expect(sent.localDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
	});

	test('nothing shows when the profile says they were active today', async ({ page }) => {
		await seedFake(page, seedWith({ streakDays: 3, lastLoginDate: { seconds: Math.floor(Date.now() / 1000) } }));
		await page.goto('/home');
		await page.waitForTimeout(1500);
		await expect(page.getByTestId('daily-reminder')).toHaveCount(0);
		expect(await events(page)).toEqual([]);
	});

	test('at most two reminders a day, counted in the shared preference keys', async ({ page }) => {
		await seedFake(page, seedWith({}));
		await page.goto('/home');
		await expect(page.getByTestId('daily-reminder')).toBeVisible();
		await page.getByTestId('rem-close').click();
		await expect(page.getByTestId('daily-reminder')).toHaveCount(0);
		await page.reload();
		await expect(page.getByTestId('daily-reminder')).toBeVisible();
		expect(await page.evaluate(() => localStorage.getItem('flutter.streak_reminder_count_u1'))).toBe('2');
		await page.reload();
		await page.waitForTimeout(1500);
		await expect(page.getByTestId('daily-reminder')).toHaveCount(0);
	});

	test('guests and people without a language see no reminder', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/home');
		await page.waitForTimeout(1500);
		await expect(page.getByTestId('daily-reminder')).toHaveCount(0);
	});

	test('dismisses itself after eight seconds', async ({ page }) => {
		await seedFake(page, seedWith({}));
		await page.goto('/home');
		await expect(page.getByTestId('daily-reminder')).toBeVisible();
		await expect(page.getByTestId('daily-reminder')).toHaveCount(0, { timeout: 12_000 });
	});
});
