import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { test, mockTranslation, ready } from './helpers';

test.use({ locale: 'en-US' });

/** Click on the empty part of a sentence line (to the right of its text): a sentence tap, not a word tap. */
async function tapSentence(page: Page, i: number): Promise<void> {
	const box = await page.locator(`p[data-i="${i}"]`).boundingBox();
	await page.mouse.click(box!.x + box!.width - 4, box!.y + box!.height / 2);
}

test.describe('sentence tap and seeking', () => {
	test('tapping a sentence (not a word) seeks to it and plays; the active sentence follows', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await tapSentence(page, 2);
		await expect(page.getByTestId('word-card')).toHaveCount(0);
		await expect(page.locator('p[aria-current="true"]')).toHaveAttribute('data-i', '2');
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		const t = await page.getByTestId('seek-slider').inputValue();
		expect(Number(t)).toBeGreaterThanOrEqual(2);
	});

	test('tapping a sentence of a text-only lesson speaks it', async ({ page }) => {
		await page.addInitScript(() => {
			const spoken: string[] = [];
			(window as unknown as { __spoken: string[] }).__spoken = spoken;
			class U {
				text: string; lang = ''; rate = 1; onend: (() => void) | null = null; onerror: (() => void) | null = null;
				constructor(t: string) { this.text = t; }
			}
			(window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = U;
			Object.defineProperty(window, 'speechSynthesis', {
				value: { speak(u: U) { spoken.push(u.text); setTimeout(() => u.onend?.(), 20); }, cancel() {} }
			});
		});
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapSentence(page, 1);
		await expect.poll(() => page.evaluate(() => (window as any).__spoken[0])).toBe("It's a nice day.");
		await expect(page.getByTestId('seek')).toHaveCount(0); // no media, no slider
	});

	test('seek slider: keyboard, labels, and the -10 s / +10 s buttons clamp to the media', async ({ page }) => {
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.getByTestId('play').click();
		const slider = page.getByTestId('seek-slider');
		await expect(slider).toBeVisible();
		await expect(slider).toHaveAccessibleName('Seek');
		const max = Number(await slider.getAttribute('max'));
		expect(max).toBeGreaterThanOrEqual(3);
		await page.getByTestId('play').click(); // pause
		await slider.focus();
		await page.keyboard.press('Home');
		await expect(slider).toHaveValue('0');
		await page.keyboard.press('ArrowRight');
		await expect(slider).toHaveValue('1');
		await expect(page.locator('p[aria-current="true"]')).toHaveAttribute('data-i', '1');
		await expect(slider).toHaveAttribute('aria-valuetext', new RegExp(`^0:01 / 0:0${max}$`));
		await page.getByTestId('fwd10').click();
		await expect(slider).toHaveValue(String(max));
		await page.getByTestId('back10').click();
		await expect(slider).toHaveValue('0');
		await expect(page.getByRole('button', { name: 'Rewind 10 seconds' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Forward 10 seconds' })).toBeVisible();
	});

	test('360px: no sideways overflow, the card clears the bar, axe is clean', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 740 });
		await mockTranslation(page);
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			await page.goto('/lesson/fx_audio_en');
			await ready(page);
			await page.getByTestId('play').click();
			await expect(page.getByTestId('seek-slider')).toBeVisible();
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
			const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(results.violations.map((v) => `${scheme}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
			const bar = await page.getByTestId('lesson-bar').boundingBox();
			await page.getByTestId('play').click(); // pause so the word stays where it is
			await page.locator('#lesson-text').focus();
			const word = await page.evaluate(() => {
				const p = document.querySelector('p[data-i="0"]') as HTMLElement;
				const r = document.createRange();
				r.setStart(p.firstChild!, 0);
				r.setEnd(p.firstChild!, 3);
				const b = r.getBoundingClientRect();
				return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
			});
			await page.mouse.click(word.x, word.y);
			const card = await page.getByTestId('word-card').boundingBox();
			expect(card!.y + card!.height).toBeLessThanOrEqual(bar!.y + 1);
		}
	});
});
