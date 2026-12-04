import { expect } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
// Wednesday 2 December 2026: the week is 30 Nov to 6 Dec.
const NOW = new Date('2026-12-02T10:00:00Z');
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'es', targetLanguages: ['es'], languageLevels: { es: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const base = (logs: Record<string, unknown>) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, activityLogs: logs });

test.describe('/progress: Sessions this week', () => {
	test('a chip counts the active days against 4, and each weekday shows done, missed or open', async ({ page }) => {
		await page.clock.setFixedTime(NOW);
		await seedFake(page, base({ 'u1:2026-11-30': { totalXP: 10 }, 'u1:2026-12-02': { totalMinutes: 3 } }));
		await page.goto('/progress');
		const card = page.getByTestId('sessions-week');
		await expect(card).toContainText('Sessions this week');
		await expect(page.getByTestId('sw-chip')).toHaveText('2/4 days');
		await expect(page.getByTestId('sw-day')).toHaveCount(7);
		const states = await page.getByTestId('sw-day').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')));
		expect(states).toEqual(['done', 'missed', 'done', 'open', 'open', 'open', 'open']);
		await expect(page.getByTestId('sw-day').nth(0)).toContainText('Monday, Session complete');
		await expect(page.getByTestId('sw-day').nth(1)).toContainText('Tuesday, No session');
		// the weekly chart below shows the same two days (one log read serves both)
		await expect(page.getByTestId('wk-totals')).toContainText('2 days active');
	});
	test('no activity: 0/4 days and today is a miss; axe is clean', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await page.clock.setFixedTime(NOW);
		await seedFake(page, base({}));
		await page.goto('/progress');
		await expect(page.getByTestId('sw-chip')).toHaveText('0/4 days');
		const states = await page.getByTestId('sw-day').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')));
		expect(states).toEqual(['missed', 'missed', 'missed', 'open', 'open', 'open', 'open']);
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
