import { expect } from '@playwright/test';
import { test, ready } from './helpers';

test.use({ locale: 'en-US' });

test.describe('subtitle files', () => {
	test('a lesson with a subtitleUrl and no transcript gets timed sentences from the SRT', async ({ page }) => {
		await page.goto('/lesson/fs_subs');
		await ready(page);
		await expect(page.locator('p[data-i]')).toHaveText(['First subtitle line.', 'Second subtitle line.', 'Third one.']);
		await expect(page.locator('p[data-i="1"]')).toHaveAttribute('data-start', '1.5');
		await expect(page.locator('#lesson-text')).not.toHaveAttribute('aria-busy', 'true');
		// timed: sentence mode exists and tapping a sentence seeks to its start
		await expect(page.getByLabel('Sentence mode')).toBeVisible();
		const box = await page.locator('p[data-i="2"]').boundingBox();
		await page.mouse.click(box!.x + box!.width - 4, box!.y + box!.height / 2);
		await expect(page.locator('p[aria-current="true"]')).toHaveAttribute('data-i', '2');
		await expect(page.getByTestId('seek-slider')).toBeVisible();
	});

	test('words of the new sentences are tappable', async ({ page }) => {
		await page.route('https://translate.googleapis.com/**', (r) => r.fulfill({ json: [[['hola', 'x', null, null, 1]], null, 'en'] }));
		await page.route('https://api.dictionaryapi.dev/**', (r) => r.fulfill({ status: 404, json: {} }));
		await page.route('https://api.mymemory.translated.net/**', (r) => r.fulfill({ json: { responseData: { translatedText: 'hola' } } }));
		await page.goto('/lesson/fs_subs');
		await ready(page);
		await expect(page.locator('p[data-i]')).toHaveCount(3);
		const at = await page.evaluate(() => {
			const p = document.querySelector('p[data-i="2"]') as HTMLElement;
			const r = document.createRange();
			r.setStart(p.firstChild!, 0);
			r.setEnd(p.firstChild!, 5);
			const b = r.getBoundingClientRect();
			return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
		});
		await page.mouse.click(at.x, at.y);
		await expect(page.locator('#card-title')).toHaveText('Third');
	});

	test('the second try (with _fluly_retry) rescues a failing first request', async ({ page }) => {
		await page.goto('/lesson/fs_subs_flaky');
		await ready(page);
		await expect(page.locator('p[data-i]')).toHaveText(['Retried line one.', 'Retried line two.']);
	});

	test('a missing subtitle file keeps the lesson text', async ({ page }) => {
		await page.goto('/lesson/fs_subs_missing');
		await ready(page);
		await page.waitForTimeout(1500);
		await expect(page.locator('p[data-i]')).toHaveText(['Fallback text only.']);
		await expect(page.locator('#lesson-text')).not.toHaveAttribute('aria-busy', 'true');
	});
});
