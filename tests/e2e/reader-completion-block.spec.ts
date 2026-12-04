import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { ready, seedFake, test, USER } from './helpers';

test.use({ locale: 'en-US' });
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
const axe = async (page: Page) => {
	await settle(page);
	const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
	expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
};
const word = (w: string, status: number) => ({ word: w, baseForm: w, language: 'en', translation: 'x', status, timesEncountered: 1, reviewCount: 1, stability: 2, difficulty: 5, lastReviewed: '2026-01-01T00:00:00.000Z', createdAt: '2025-12-01T00:00:00.000Z', userId: 'u1' });
// fx_story_en: "Hello world." / "It's a nice day." / "Don't panic!"
const WORDS = ['hello', 'world', "it's", 'a', 'nice', 'day', "don't", 'panic'];

test.describe('completion block (CompletionInfoView)', () => {
	test('Lesson Complete!, the stats, the nudge with its bar, and Finish Anyway', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		const block = page.getByTestId('finish');
		await expect(block.getByRole('heading', { name: 'Lesson Complete!' })).toBeVisible();
		await expect(block).toContainText('The Tall Man');
		await expect(block.getByText('Learned', { exact: true })).toBeVisible();
		await expect(block.getByText('XP Gained', { exact: true })).toBeVisible();
		await expect(block.getByText('Day Streak', { exact: true })).toHaveCount(0); // no streak earned
		await expect(page.getByTestId('finish-xp')).toHaveText('20');
		await expect(page.getByTestId('finish-nudge')).toContainText('Earn More XP');
		await expect(page.getByTestId('finish-nudge')).toContainText("Tap all unknown words and set status to 'Learning' or 'Known' to unlock max XP for this lesson.");
		await expect(page.getByTestId('finish-nudge').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
		await expect(page.getByTestId('finish-btn')).toHaveText('Finish Anyway');
		await expect(page.getByTestId('finish-speak')).toHaveCount(0);
		await axe(page);
		await page.getByTestId('finish-btn').click();
		await expect(block).toHaveAttribute('data-complete', 'true');
		await expect(page.getByTestId('finish-speak')).toBeVisible();
	});

	test('with nothing unknown the nudge is Master Explorer! and the day streak shows once earned', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: USER }, vocab: { u1: Object.fromEntries(WORDS.map((w) => [w, word(w, 2)])) } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect.poll(() => page.evaluate(() => (window as any).__flulyReader.vocabularySize)).toBe(WORDS.length);
		await expect(page.getByTestId('finish-nudge')).toContainText('Master Explorer!');
		await expect(page.getByTestId('finish-nudge')).toContainText('You almost know every word in this lesson. Maximum XP awarded!');
		await page.getByTestId('finish-btn').click();
		await expect(page.getByTestId('finish-streak')).toHaveText('1');
		await expect(page.getByTestId('finish-streak-note')).toHaveText('You started a 1-day streak today!');
		await axe(page);
	});

	test('sentence mode: the block shows only on the last sentence', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('fluly_web.sentence_mode', '1'));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect(page.getByTestId('finish')).toBeHidden();
		await page.getByRole('button', { name: 'Next sentence' }).click();
		await expect(page.getByTestId('finish')).toBeHidden();
		await page.getByRole('button', { name: 'Next sentence' }).click();
		await expect(page.getByTestId('sentence-count')).toHaveText('3 / 3');
		await expect(page.getByTestId('finish')).toBeVisible();
	});
});
