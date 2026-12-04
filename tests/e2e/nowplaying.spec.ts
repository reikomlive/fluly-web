import { expect } from '@playwright/test';
import { test } from './helpers';
import { ready, seedFake } from './helpers';

test.use({ locale: 'en-US' });
const guestSeed = { sessionUid: null, users: {} };
const timeOf = (page: import('@playwright/test').Page) =>
	page.getByTestId('now-playing').locator('.time').innerText().then((t) => {
		const [m, s] = t.split('/')[0].trim().split(':').map(Number);
		return m * 60 + s;
	});

test.describe('global now-playing bar', () => {
	test('audio keeps playing across in-app navigation (no page reload) and the bar controls it', async ({ page }) => {
		await seedFake(page, guestSeed);
		await page.route('**/catalog/cards/**', (r) => r.fulfill({ status: 404, body: '' }));
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"en"'));
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.evaluate(() => ((window as any).__noReload = 'same-document'));
		await page.getByTestId('play').click();
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		await expect(page.getByTestId('now-playing')).toHaveCount(0); // the lesson's own bar is showing
		await page.getByTestId('reader-exit').click(); // reading mode's way back: client-side navigation to Home
		await expect(page).toHaveURL(/\/home$/);
		expect(await page.evaluate(() => (window as any).__noReload)).toBe('same-document');
		const bar = page.getByTestId('now-playing');
		await expect(bar).toBeVisible();
		await expect(bar).toContainText('Audio Lesson');
		await expect(page.getByTestId('np-toggle')).toHaveAccessibleName('Pause');
		const t1 = await timeOf(page);
		await expect.poll(() => timeOf(page), { timeout: 5000 }).toBeGreaterThan(t1); // time moves while on another page
		await page.getByTestId('np-toggle').click();
		await expect(page.getByTestId('np-toggle')).toHaveAccessibleName('Play');
		await page.getByTestId('np-toggle').click();
		await expect(page.getByTestId('np-toggle')).toHaveAccessibleName('Pause');
	});

	test('returning to the lesson takes the audio back, still playing from where it was', async ({ page }) => {
		await seedFake(page, guestSeed);
		await page.route('**/catalog/cards/**', (r) => r.fulfill({ status: 404, body: '' }));
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"en"'));
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.evaluate(() => ((window as any).__noReload = 1));
		await page.getByTestId('play').click();
		await expect(page.locator('p[aria-current="true"]')).toHaveAttribute('data-i', '0');
		await page.getByTestId('reader-exit').click();
		await expect(page.getByTestId('now-playing')).toBeVisible();
		await page.getByTestId('np-title').click();
		await expect(page).toHaveURL(/\/lesson\/fx_audio_en$/);
		expect(await page.evaluate(() => (window as any).__noReload)).toBe(1); // never reloaded
		await page.locator('#lesson-text').focus(); // load the interactive reader if it has not loaded yet
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause'); // reclaimed, still playing
		await expect(page.getByTestId('now-playing')).toHaveCount(0);
		await expect(page.locator('p[aria-current="true"]')).toHaveCount(1);
	});

	test('close stops the audio and saves the resume position', async ({ page }) => {
		await seedFake(page, guestSeed);
		await page.route('**/catalog/cards/**', (r) => r.fulfill({ status: 404, body: '' }));
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"en"'));
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.getByTestId('play').click();
		await page.getByTestId('reader-exit').click();
		await expect.poll(() => timeOf(page), { timeout: 8000 }).toBeGreaterThanOrEqual(2); // resume is only saved past 1 s
		await page.getByTestId('np-close').click();
		await expect(page.getByTestId('now-playing')).toHaveCount(0);
		const resume = await page.evaluate(() => JSON.parse(localStorage.getItem('flutter.lesson_resume_v1:guest:en') ?? 'null'));
		expect(resume[0]).toBe('fx_audio_en');
		expect(Number(resume[2])).toBeGreaterThan(900);
	});

	test('a text-only lesson never shows the bar', async ({ page }) => {
		await seedFake(page, guestSeed);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('reader-exit').click();
		await expect(page.getByTestId('now-playing')).toHaveCount(0); // nothing was playing
	});

	test('opening a different lesson that has its own media stops the old audio', async ({ page }) => {
		const card = { id: 'fx_audio_2', title: 'Second Audio', language: 'en', type: 'audio', owner: 'system_podcast', imageUrl: null, difficulty: 'A1', genre: 'general', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'audio', sample: 'another one' };
		await seedFake(page, guestSeed);
		await page.addInitScript(() => {
			localStorage.setItem('flutter.guest_language_code', '"en"');
			localStorage.setItem('flutter.guest_level_en', '"A1"');
		});
		await page.route('**/catalog/cards/en/manifest.json', (r) => r.fulfill({ json: { language: 'en', total: 1, pageSize: 50, sections: { audio: { count: 1, pages: 1 } } } }));
		await page.route('**/catalog/cards/en/pool.json', (r) => r.fulfill({ json: [card] }));
		await page.route('**/catalog/cards/en/all.json', (r) => r.fulfill({ json: [card] }));
		await page.route('**/catalog/cards/en/audio/head.json', (r) => r.fulfill({ json: [card] }));
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.getByTestId('play').click();
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		await page.getByTestId('reader-exit').click();
		await expect(page.getByTestId('now-playing')).toBeVisible();
		await page.getByTestId('lesson-card').first().click();
		await expect(page).toHaveURL(/\/lesson\/fx_audio_2$/);
		await page.locator('#lesson-text').focus();
		await expect(page.getByTestId('play')).toHaveAccessibleName('Play'); // the new lesson is not playing
		await expect(page.getByTestId('now-playing')).toHaveCount(0); // and the old audio is gone
	});
});
