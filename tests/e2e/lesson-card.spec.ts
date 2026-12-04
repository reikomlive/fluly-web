import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { test, USER, lsJson, mockTranslation, ready, seedFake, tapWord } from './helpers';

test.use({ locale: 'en-US' });
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('fluly_web.native_language', 'es'));
});

const seed = { sessionUid: 'u1', users: { u1: USER } };

async function stubSpeech(page: import('@playwright/test').Page): Promise<void> {
	await page.addInitScript(() => {
		const spoken: string[] = [];
		(window as unknown as { __spoken: string[] }).__spoken = spoken;
		class U {
			text: string;
			lang = '';
			rate = 1;
			onend: (() => void) | null = null;
			onerror: (() => void) | null = null;
			constructor(t: string) {
				this.text = t;
			}
		}
		(window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = U;
		Object.defineProperty(window, 'speechSynthesis', {
			value: {
				speak(u: U) {
					spoken.push(u.text);
					setTimeout(() => u.onend?.(), 20);
				},
				cancel() {}
			}
		});
	});
}

test.describe('word card', () => {
	test('rank row: New, 1 to 4, Known; the current status is pressed', async ({ page }) => {
		await mockTranslation(page);
		await seedFake(page, { ...seed, vocab: { u1: { world: { word: 'world', language: 'en', status: 3, translation: 'mundo' } } } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		const group = page.getByRole('group', { name: 'Rank word knowledge' });
		await expect(group.getByRole('button')).toHaveText(['New', '1', '2', '3', '4', 'Known']);
		await expect(group.getByRole('button', { name: '3' })).toHaveAttribute('aria-pressed', 'true');
		await expect(group.locator('[aria-pressed="true"]')).toHaveCount(1);
		await page.getByTestId('word-card').getByRole('button', { name: 'Close' }).click();
		await tapWord(page, 0, 'Hello');
		await expect(page.getByRole('group', { name: 'Rank word knowledge' }).getByRole('button', { name: 'New' })).toHaveAttribute('aria-pressed', 'true');
	});

	test('loading state while the translation loads, then the text', async ({ page }) => {
		await page.route('https://translate.googleapis.com/**', async (r) => {
			await new Promise((res) => setTimeout(res, 1200));
			await r.fulfill({ json: [[['hola mock', 'x', null, null, 1]], null, 'en'] });
		});
		await page.route('https://api.dictionaryapi.dev/**', (r) => r.fulfill({ status: 404, json: {} }));
		await page.route('https://api.mymemory.translated.net/**', (r) => r.fulfill({ json: { responseData: { translatedText: 'hola mock' } } }));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await expect(page.getByTestId('translation')).toHaveAttribute('aria-busy', 'true');
		await expect(page.getByTestId('save-3').locator('.spin')).toHaveCount(1);
		await expect(page.getByTestId('translation')).toContainText('hola mock', { timeout: 8000 });
		await expect(page.getByTestId('translation')).toHaveAttribute('aria-busy', 'false');
		await expect(page.getByTestId('save-3').locator('.spin')).toHaveCount(0);
	});

	test('a rank tapped while loading waits for the translation and saves it', async ({ page }) => {
		await page.route('https://translate.googleapis.com/**', async (r) => {
			await new Promise((res) => setTimeout(res, 800));
			await r.fulfill({ json: [[['hola mock', 'x', null, null, 1]], null, 'en'] });
		});
		await page.route('https://api.dictionaryapi.dev/**', (r) => r.fulfill({ status: 404, json: {} }));
		await page.route('https://api.mymemory.translated.net/**', (r) => r.fulfill({ json: { responseData: { translatedText: 'hola mock' } } }));
		await seedFake(page, seed);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await page.getByTestId('save-2').click();
		await expect.poll(() => page.evaluate(() => (window as any).__flulyFake.vocabWrites.length)).toBe(1);
		await expect(page.getByTestId('word-card')).toHaveCount(0);
	});

	test('the speaker button says the word in the lesson language', async ({ page }) => {
		await mockTranslation(page);
		await stubSpeech(page);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await page.getByTestId('speak').click();
		await expect.poll(() => page.evaluate(() => (window as any).__spoken)).toEqual(['world']);
	});

	test('a saved status closes the card, returns focus to the text and clears a phrase selection', async ({ page }) => {
		await mockTranslation(page);
		await seedFake(page, seed);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.evaluate(() => {
			const p = document.querySelector('p[data-i="0"]') as HTMLElement;
			const node = p.firstChild as Text;
			const sel = getSelection()!;
			const r = document.createRange();
			r.setStart(node, 0);
			r.setEnd(node, 11);
			sel.removeAllRanges();
			sel.addRange(r);
			p.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
		});
		await expect(page.getByTestId('word-card')).toBeVisible();
		await expect(page.locator('#card-title')).toHaveText('Hello world');
		await page.getByTestId('save-4').click();
		await expect(page.getByTestId('word-card')).toHaveCount(0);
		await expect(page.locator('#lesson-text')).toBeFocused();
		expect(await page.evaluate(() => getSelection()!.toString())).toBe('');
		const w = await page.evaluate(() => (window as any).__flulyFake.vocabWrites[0]);
		expect(w.write.status).toBe(4);
	});

	test('New (status 0) is saved like any other status', async ({ page }) => {
		await mockTranslation(page);
		await seedFake(page, seed);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await page.getByTestId('save-0').click();
		await expect.poll(() => page.evaluate(() => (window as any).__flulyFake.vocabWrites.length)).toBe(1);
		expect((await page.evaluate(() => (window as any).__flulyFake.vocabWrites[0])).write.status).toBe(0);
	});

	test('a failed translation shows the error, keeps the card and writes nothing', async ({ page }) => {
		await seedFake(page, seed);
		await page.route('https://translate.googleapis.com/**', (r) => r.fulfill({ status: 500, body: '' }));
		await page.route('https://api.dictionaryapi.dev/**', (r) => r.fulfill({ status: 404, json: {} }));
		await page.route('https://api.mymemory.translated.net/**', (r) => r.fulfill({ status: 500, body: '' }));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await expect(page.getByTestId('translation')).toHaveAttribute('aria-busy', 'false', { timeout: 8000 });
		await page.getByTestId('save-5').click();
		await expect(page.getByTestId('toast')).toHaveText('The translation could not be verified. Please try again.');
		await expect(page.getByTestId('word-card')).toBeVisible();
		expect(await page.evaluate(() => (window as any).__flulyFake.vocabWrites.length)).toBe(0);
	});

	test('guest: "Word status updated" shows once, with the Flutter pref key', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await page.getByTestId('save-2').click();
		await expect(page.getByTestId('toast')).toHaveText('Word status updated');
		expect(await lsJson(page, 'reader_status_hint_seen')).toBe(true);
		await expect(page.getByTestId('toast')).toHaveCount(0, { timeout: 6000 });
		await tapWord(page, 1, 'nice');
		await page.getByTestId('save-1').click();
		await expect(page.getByTestId('word-card')).toHaveCount(0);
		await page.waitForTimeout(300);
		await expect(page.getByTestId('toast')).toHaveCount(0);
	});

	test('guest who has seen the hint never sees it again', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('flutter.reader_status_hint_seen', 'true'));
		await mockTranslation(page);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await page.getByTestId('save-2').click();
		await expect(page.getByTestId('word-card')).toHaveCount(0);
		await page.waitForTimeout(300);
		await expect(page.getByTestId('toast')).toHaveCount(0);
	});

	test('signed in: the hint is stored in users/{uid}/preferences/reader and shown once', async ({ page }) => {
		await mockTranslation(page);
		await seedFake(page, seed);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await page.getByTestId('save-2').click();
		await expect(page.getByTestId('toast')).toHaveText('Word status updated');
		await expect.poll(() => page.evaluate(() => (window as any).__flulyFake.readerHintWrites)).toEqual(['u1']);
	});

	test('signed in with the flag already set: no hint', async ({ page }) => {
		await mockTranslation(page);
		await seedFake(page, { ...seed, readerStatusHintSeen: { u1: true } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await page.getByTestId('save-2').click();
		await expect(page.getByTestId('word-card')).toHaveCount(0);
		await page.waitForTimeout(300);
		await expect(page.getByTestId('toast')).toHaveCount(0);
		expect(await page.evaluate(() => (window as any).__flulyFake.readerHintWrites)).toEqual([]);
	});

	test('media pauses while the card is open and resumes when it closes', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.getByTestId('play').click();
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		await tapWord(page, 0, 'One');
		await expect(page.getByTestId('word-card')).toBeVisible();
		await expect(page.getByTestId('play')).toHaveAccessibleName('Play');
		await page.getByTestId('word-card').getByRole('button', { name: 'Close' }).click();
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
	});

	test('media that was already paused stays paused after the card closes', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await tapWord(page, 0, 'One');
		await page.getByTestId('word-card').getByRole('button', { name: 'Close' }).click();
		await page.waitForTimeout(400);
		await expect(page.getByTestId('play')).toHaveAccessibleName('Play');
	});

	test('360px: no sideways overflow and axe is clean with the card open', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 740 });
		await mockTranslation(page);
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			await page.goto('/lesson/fx_story_en');
			await ready(page);
			await tapWord(page, 0, 'world');
			await expect(page.getByTestId('translation')).toHaveAttribute('aria-busy', 'false');
			await page.getByTestId('save-5').focus();
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
			const card = await page.getByTestId('word-card').boundingBox();
			expect(card!.x).toBeGreaterThanOrEqual(0);
			expect(card!.x + card!.width).toBeLessThanOrEqual(360);
			// axe measures colours: let the card's and the rank's transitions finish first
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(results.violations.map((v) => `${scheme}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});
});
