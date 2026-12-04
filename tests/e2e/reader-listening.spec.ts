import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { mockTranslation, ready, tapWord, test } from './helpers';

test.use({ locale: 'en-US' });
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
const hidden = (page: Page) => page.locator('#lesson-text p:not([data-revealed])').count();

test.describe('listening mode (isListeningMode)', () => {
	test('off by default; on blurs every sentence behind "Tap to Reveal" and turning it off shows them all', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		const toggle = page.getByTestId('listening-toggle');
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		await expect(page.locator('#lesson-text')).not.toHaveAttribute('data-listening');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await expect(page.locator('#lesson-text')).toHaveAttribute('data-listening', '');
		await expect(page.locator('#lesson-text')).toHaveCSS('--reveal-label', '"Tap to Reveal"');
		expect(await hidden(page)).toBe(3);
		// the label is drawn by the blurred sentence's ::after
		expect(await page.locator('p[data-i="0"]').evaluate((p) => getComputedStyle(p, '::after').content)).toBe('"Tap to Reveal"');
		await settle(page);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		expect(await hidden(page)).toBe(0);
		expect(await page.locator('p[data-i="0"]').evaluate((p) => getComputedStyle(p, '::after').content)).toBe('none');
	});

	test('a tap on a hidden sentence only reveals it (no word card); the next tap on a word opens the card', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('listening-toggle').click();
		await tapWord(page, 0, 'world');
		await expect(page.locator('p[data-i="0"]')).toHaveAttribute('data-revealed', '');
		await expect(page.getByTestId('word-card')).toHaveCount(0);
		expect(await hidden(page)).toBe(2);
		await tapWord(page, 0, 'world');
		await expect(page.getByTestId('word-card')).toBeVisible();
	});

	test('keyboard: Enter on a hidden word reveals the sentence first', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('listening-toggle').click();
		await page.locator('#lesson-text').focus();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('Enter');
		await expect(page.locator('p[data-i="0"]')).toHaveAttribute('data-revealed', '');
		await expect(page.getByTestId('word-card')).toHaveCount(0);
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('word-card')).toBeVisible();
	});

	test('sentence mode: each new sentence is hidden again', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('fluly_web.sentence_mode', '1'));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('listening-toggle').click();
		const active = page.locator('p[aria-current="true"]');
		await active.click();
		await expect(active).toHaveAttribute('data-revealed', '');
		await page.getByRole('button', { name: 'Next sentence' }).click();
		await expect(page.locator('p[aria-current="true"]')).toHaveAttribute('data-i', '1');
		await expect(page.locator('p[aria-current="true"]')).not.toHaveAttribute('data-revealed');
	});
});
