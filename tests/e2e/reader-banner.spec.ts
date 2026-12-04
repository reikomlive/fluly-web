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

test.describe('vocabulary progress banner (LessonVocabProgressBanner)', () => {
	test('new words: a progress bar at 0 and the four-colour legend', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		const banner = page.getByTestId('vocab-banner');
		await expect(banner).toBeVisible();
		await expect(page.getByTestId('vocab-banner-bar')).toHaveAttribute('aria-valuenow', '0');
		await expect(page.getByTestId('vocab-banner-bar')).toHaveAttribute('aria-valuemax', String(WORDS.length));
		await expect(page.getByTestId('vocab-banner-legend')).toHaveText(/1: Unknown\s*2: Learning\s*3: Seen before\s*4: Mastered/);
		// it sits right before the lesson text
		expect(await page.evaluate(() => document.getElementById('lesson-text')?.previousElementSibling?.getAttribute('data-testid'))).toBe('vocab-banner');
		await axe(page);
	});

	test('every word known: the gold note', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: USER }, vocab: { u1: Object.fromEntries(WORDS.map((w) => [w, word(w, 2)])) } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect(page.getByTestId('vocab-banner-known')).toContainText('You already know all the words here!');
		await expect(page.getByTestId('vocab-banner-known')).toContainText('Keep reading to reinforce your knowledge.');
		await axe(page);
	});

	test('sentence mode shows no banner', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('fluly_web.sentence_mode', '1'));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect(page.getByTestId('vocab-banner')).toHaveCount(0);
	});
});

test.describe('sentence view: Restart Sentence', () => {
	test('replays the shown sentence from its start, and only shows in sentence mode', async ({ page }) => {
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await expect(page.getByTestId('restart-sentence')).toHaveCount(0);
		await page.getByLabel('Sentence mode').check();
		await page.getByRole('button', { name: 'Next sentence' }).click();
		await expect(page.getByTestId('sentence-count')).toHaveText('2 / 3');
		await page.getByTestId('restart-sentence').click();
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		await expect(page.locator('#lesson-text p:visible')).toHaveAttribute('data-i', '1');
	});
});
