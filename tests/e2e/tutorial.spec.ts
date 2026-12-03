import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { lsJson, ready, seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const flags = (page: Page, active: boolean, home = false, reader = false) =>
	page.addInitScript(([a, h, r]) => {
		if (sessionStorage.getItem('__seeded_tutorial')) return; // once per tab, so a navigation does not undo what the page wrote
		sessionStorage.setItem('__seeded_tutorial', '1');
		localStorage.setItem('flutter.first_time_tutorial_active_v1', String(a));
		localStorage.setItem('flutter.has_seen_home_lesson_guide_v1', String(h));
		localStorage.setItem('flutter.has_seen_reader_tutorial_v2', String(r));
	}, [active, home, reader] as const);
const guest = (page: Page) => page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));

test.describe('first-time tutorial (shared Flutter flags)', () => {
	test('nothing shows when the flow was never started', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/home');
		await expect(page.getByTestId('learning-language')).toBeVisible();
		await expect(page.getByTestId('home-guide')).toHaveCount(0);
		await page.goto('/lesson/fx_story_en');
		await page.waitForTimeout(1200);
		await expect(page.getByTestId('reader-tutorial')).toHaveCount(0);
	});

	test('Home step: the guide opens a real lesson, completes only its own flag, and the Reader step is still pending', async ({ page }) => {
		await flags(page, true);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/home');
		await expect(page.getByTestId('home-guide')).toContainText('FIRST-TIME GUIDE · 1 OF 2');
		await page.getByTestId('guide-start').click();
		await expect(page).toHaveURL(/\/lesson\//);
		expect(await lsJson(page, 'has_seen_home_lesson_guide_v1')).toBe(true);
		expect(await lsJson(page, 'has_seen_reader_tutorial_v2')).toBe(false);
		expect(await lsJson(page, 'first_time_tutorial_active_v1')).toBe(true);
	});

	test('Skip tutorial on Home ends the whole flow, legacy marker included', async ({ page }) => {
		await flags(page, true);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/home');
		await page.getByTestId('guide-skip').click();
		await expect(page.getByTestId('home-guide')).toHaveCount(0);
		expect(await lsJson(page, 'first_time_tutorial_active_v1')).toBe(false);
		expect(await lsJson(page, 'has_seen_home_lesson_guide_v1')).toBe(true);
		expect(await lsJson(page, 'has_seen_reader_tutorial_v2')).toBe(true);
		expect(await lsJson(page, 'has_seen_reader_tutorial_v1')).toBe(true);
	});

	test('guests get the guide too', async ({ page }) => {
		await flags(page, true);
		await guest(page);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/home');
		await expect(page.getByTestId('home-guide')).toBeVisible();
	});

	test('Reader step: three coach marks on a text lesson (word, phrase, reading view), Done marks everything seen', async ({ page }) => {
		await flags(page, true, true, false);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect(page.getByTestId('reader-tutorial')).toBeVisible();
		await expect(page.getByTestId('coach-step')).toHaveText('READER GUIDE · 1 OF 3');
		await expect(page.getByRole('heading', { name: 'Tap a word' })).toBeVisible();
		const word = await page.getByTestId('coach-spot').boundingBox();
		const first = await page.evaluate(() => {
			const p = document.querySelector('p[data-i="0"]') as HTMLElement;
			const range = document.createRange();
			range.setStart(p.firstChild as Text, 0);
			range.setEnd(p.firstChild as Text, 5);
			const r = range.getBoundingClientRect();
			return { x: r.left, y: r.top };
		});
		expect(Math.abs((word?.x ?? 0) - (first.x - 5))).toBeLessThan(2); // the spotlight sits on "Hello"
		await page.getByTestId('coach-next').click();
		await expect(page.getByRole('heading', { name: 'Drag to translate a phrase' })).toBeVisible();
		await page.getByTestId('coach-next').click();
		// Flutter's bar has the mode switch on every lesson (TutorialKeys.modeSwitch), so text lessons get this step too
		await expect(page.getByRole('heading', { name: 'Change your reading view' })).toBeVisible();
		await expect(page.getByTestId('coach-next')).toHaveText('Done');
		await page.getByTestId('coach-next').click();
		await expect(page.getByTestId('reader-tutorial')).toHaveCount(0);
		expect(await lsJson(page, 'first_time_tutorial_active_v1')).toBe(false);
		expect(await lsJson(page, 'has_seen_reader_tutorial_v2')).toBe(true);
		await page.reload();
		await page.waitForTimeout(1200);
		await expect(page.getByTestId('reader-tutorial')).toHaveCount(0);
	});

	test('Skip and Escape both finish the guide', async ({ page }) => {
		await flags(page, true);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('coach-skip').click();
		expect(await lsJson(page, 'has_seen_reader_tutorial_v2')).toBe(true);
		await page.evaluate(() => {
			localStorage.setItem('flutter.first_time_tutorial_active_v1', 'true');
			localStorage.setItem('flutter.has_seen_reader_tutorial_v2', 'false');
		});
		await page.reload();
		await ready(page);
		await expect(page.getByTestId('reader-tutorial')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('reader-tutorial')).toHaveCount(0);
		expect(await lsJson(page, 'has_seen_reader_tutorial_v2')).toBe(true);
	});

	test('the reading view step appears on a lesson that has the sentence mode switch', async ({ page }) => {
		await flags(page, true);
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		const mode = page.locator('[data-tutorial="mode"]');
		test.skip((await mode.count()) === 0, 'the fixture audio lesson has no timed text');
		await page.getByTestId('coach-next').click();
		await page.getByTestId('coach-next').click();
		await expect(page.getByTestId('coach-step')).toHaveText('READER GUIDE · 3 OF 3');
		await expect(page.getByRole('heading', { name: 'Change your reading view' })).toBeVisible();
	});

	test('Settings > Restart Tutorial resets the three flags and removes the legacy one', async ({ page }) => {
		await page.addInitScript(() => {
			if (sessionStorage.getItem('__seeded_tutorial')) return;
			sessionStorage.setItem('__seeded_tutorial', '1');
			localStorage.setItem('flutter.has_seen_reader_tutorial_v1', 'true');
			localStorage.setItem('flutter.first_time_tutorial_active_v1', 'false');
		});
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/settings');
		await page.getByTestId('set-tutorial').click();
		await expect(page.getByTestId('set-tutorial-done')).toBeVisible();
		expect(await lsJson(page, 'first_time_tutorial_active_v1')).toBe(true);
		expect(await lsJson(page, 'has_seen_home_lesson_guide_v1')).toBe(false);
		expect(await lsJson(page, 'has_seen_reader_tutorial_v2')).toBe(false);
		expect(await lsJson(page, 'has_seen_reader_tutorial_v1')).toBeNull();
		await page.goto('/home');
		await expect(page.getByTestId('home-guide')).toBeVisible();
	});
});
