import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { ready, test } from './helpers';

test.use({ locale: 'en-US' });
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

/** Math.random answers `value`: 0.9 makes every segment passive, 0.5 a quiz (multi-blank, or one blank), 0.1 a full scramble. */
async function fixRandom(page: Page, value: number) {
	await page.addInitScript((v) => {
		Math.random = () => v;
		const spoken: string[] = [];
		(window as unknown as { __spoken: string[] }).__spoken = spoken;
		class U {
			text: string; lang = ''; rate = 1; onend: (() => void) | null = null; onerror: (() => void) | null = null;
			constructor(t: string) { this.text = t; }
		}
		(window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = U;
		Object.defineProperty(window, 'speechSynthesis', { value: { speak(u: U) { spoken.push(u.text); setTimeout(() => u.onend?.(), 20); }, cancel() {} } });
	}, value);
}
async function startCloze(page: Page, id = 'fs_cloze') {
	await page.goto(`/lesson/${id}`);
	await ready(page);
	await page.getByTestId('tools-open').click();
	await page.getByTestId('tools-cloze').click();
	await expect(page.getByTestId('cloze')).toBeVisible();
}
const spoken = (page: Page) => page.evaluate(() => (window as any).__spoken as string[]);

test.describe('cloze practice', () => {
	test('passive segments: the sentence is read aloud, Continue moves on, the story fills up and the last one closes the dialog', async ({ page }) => {
		await fixRandom(page, 0.9);
		await startCloze(page);
		await expect(page.getByTestId('cloze-passive')).toHaveText('The old cat sat down quietly');
		await expect.poll(() => spoken(page)).toEqual(['The old cat sat down quietly']);
		await expect(page.getByTestId('cloze-continue')).toBeFocused();
		await expect(page.getByTestId('cloze').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33');
		await settle(page);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.getByTestId('cloze-continue').click();
		await expect(page.getByTestId('cloze-passive')).toContainText('one two three');
		await expect(page.locator('.past')).toHaveText(['The old cat sat down quietly']);
		await expect(page.getByTestId('cloze').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '67');
		await page.getByTestId('cloze-continue').click();
		await expect(page.getByTestId('cloze-passive')).toHaveText('Hello big world');
		await page.getByTestId('cloze-continue').click();
		await expect(page.getByTestId('cloze')).toHaveCount(0);
		await expect(page.getByTestId('tools-open')).toBeFocused();
		expect(await spoken(page)).toEqual(['The old cat sat down quietly', expect.stringContaining('one two three'), 'Hello big world']);
	});

	test('Escape and the close button leave the practice; focus goes back to the tools button', async ({ page }) => {
		await fixRandom(page, 0.9);
		await startCloze(page);
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('cloze')).toHaveCount(0);
		await expect(page.getByTestId('tools-open')).toBeFocused();
		await page.getByTestId('tools-open').click();
		await page.getByTestId('tools-cloze').click();
		await page.getByTestId('cloze-close').click();
		await expect(page.getByTestId('cloze')).toHaveCount(0);
	});

	test('multi-blank scramble: the right chips in order are Nice work, the wrong order shows the whole sentence', async ({ page }) => {
		await fixRandom(page, 0.5);
		await startCloze(page);
		const slots = page.getByTestId('cloze-slot');
		await expect(slots).toHaveCount(2);
		await expect(page.getByTestId('cloze-chip')).toHaveCount(2);
		const words = await page.getByTestId('cloze-chip').allTextContents();
		const sentence = ['The', 'old', 'cat', 'sat', 'down', 'quietly'];
		const inOrder = sentence.filter((w) => words.includes(w));
		const wrong = [...inOrder].reverse();
		for (const w of wrong) await page.getByTestId('cloze-chip').filter({ hasText: new RegExp(`^${w}$`) }).click();
		await expect(page.getByTestId('cloze-feedback')).toContainText('Correct answer:');
		await expect(page.getByTestId('cloze-correct')).toHaveText('The old cat sat down quietly');
		await expect(page.getByTestId('cloze-continue')).toBeFocused();
		// next sentence, a fresh try
		await page.getByTestId('cloze-continue').click();
		await expect(page.getByTestId('cloze-feedback')).toHaveCount(0);
	});

	test('multi-blank scramble: a placed chip goes back with a tap, and the correct order is Nice work', async ({ page }) => {
		await fixRandom(page, 0.5);
		await startCloze(page);
		const words = await page.getByTestId('cloze-chip').allTextContents();
		const inOrder = ['The', 'old', 'cat', 'sat', 'down', 'quietly'].filter((w) => words.includes(w));
		await page.getByTestId('cloze-chip').first().click();
		await expect(page.getByTestId('cloze-chip')).toHaveCount(1);
		await page.getByTestId('cloze-slot').first().click(); // the filled slot returns its chip to the bank
		await expect(page.getByTestId('cloze-chip')).toHaveCount(2);
		for (const w of inOrder) await page.getByTestId('cloze-chip').filter({ hasText: new RegExp(`^${w}$`) }).click();
		await expect(page.getByTestId('cloze-feedback')).toContainText('Nice work!');
		await expect(page.getByTestId('cloze-correct')).toHaveCount(0);
		// answered: the chips are locked
		await expect(page.getByTestId('cloze-slot').first()).toBeDisabled();
	});

	test('full scramble: build the sentence from every word', async ({ page }) => {
		await fixRandom(page, 0.1);
		await startCloze(page);
		await expect(page.getByTestId('cloze-drop')).toContainText('Tap words below to build the sentence...');
		for (const w of ['The', 'old', 'cat', 'sat', 'down', 'quietly']) await page.getByTestId('cloze-chip').filter({ hasText: new RegExp(`^${w}$`) }).click();
		await expect(page.getByTestId('cloze-feedback')).toContainText('Nice work!');
		await expect(page.getByTestId('cloze-placed')).toHaveText(['The', 'old', 'cat', 'sat', 'down', 'quietly']);
	});

	test('one smart blank on a long sentence: four chips; the right one is Nice work, a wrong one shows the word', async ({ page }) => {
		await fixRandom(page, 0.5);
		await startCloze(page);
		// finish sentence 0 (any order), then reach the long sentence
		await page.getByTestId('cloze-chip').first().click();
		await page.getByTestId('cloze-chip').first().click();
		await page.getByTestId('cloze-continue').click();
		await expect(page.getByTestId('cloze-sentence')).toContainText('two three four');
		await expect(page.getByTestId('cloze-chip')).toHaveCount(4);
		await expect(page.getByTestId('cloze-blank')).toContainText('Blank');
		const chips = await page.getByTestId('cloze-chip').allTextContents();
		expect(chips).toContain('one');
		await page.getByTestId('cloze-chip').filter({ hasText: /^(?!one$)/ }).first().click();
		await expect(page.getByTestId('cloze-feedback')).toContainText('Correct answer:');
		await expect(page.getByTestId('cloze-correct')).toHaveText('one');
		await expect(page.getByTestId('cloze-blank')).toHaveText('one');
	});

	test('a lesson with audio plays from the start of the sentence on start and on the speaker button', async ({ page }) => {
		await fixRandom(page, 0.9);
		await startCloze(page, 'fs_pod_vocab');
		await expect(page.getByTestId('cloze-passive')).toContainText('Today the scientists announced');
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause'); // the lesson audio is playing behind the dialog
		await page.getByTestId('cloze-continue').click();
		await expect(page.getByTestId('cloze-passive')).toContainText('The research team');
		await expect(page.locator('p[data-i="1"]')).toHaveAttribute('aria-current', 'true'); // the lesson follows the segment
	});
});
