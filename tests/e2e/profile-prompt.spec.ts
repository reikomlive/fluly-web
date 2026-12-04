import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const DAY = 86_400_000;
const KEY = (s: string) => `flutter.profile_prompt_v1_u1_${s}`;
const seed = (doc: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
	sessionUid: 'u1',
	pushSupported: false,
	users: { u1: { email: 'a@b.c', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c', topics: [], learningGoal: null, doc: { createdAt: { seconds: Math.floor((Date.now() - 10 * DAY) / 1000), nanoseconds: 0 }, ...doc } } } },
	...extra
});
/** Device state as the Flutter app would have left it. */
const prefs = (page: Page, values: Record<string, number | boolean>) =>
	page.addInitScript((v) => {
		if (!sessionStorage.getItem('__pp_seeded')) {
			sessionStorage.setItem('__pp_seeded', '1');
			for (const [k, x] of Object.entries(v)) localStorage.setItem(k, JSON.stringify(x));
		}
	}, values);
const stored = (page: Page, k: string) => page.evaluate((x) => localStorage.getItem(x), k);
async function open(page: Page, path: string) {
	await page.clock.install({ time: Date.now() });
	await page.goto(path);
	await expect(page.locator('[data-testid^="tab-"]').first()).toBeVisible();
}
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

test.describe('contextual profile prompt', () => {
	test('not shown on the first visit (2 visits needed); the visit is counted after 8 s', async ({ page }) => {
		await seedFake(page, seed());
		await open(page, '/library');
		await page.clock.runFor(7000);
		expect(await stored(page, KEY('visits_1'))).toBeNull();
		await page.clock.runFor(1500);
		await expect.poll(() => stored(page, KEY('visits_1'))).toBe('1');
		await expect(page.getByTestId('pp-card')).toHaveCount(0);
	});

	test('second visit: shown after 8 s, not before; the topics question on Library', async ({ page }) => {
		await seedFake(page, seed());
		await prefs(page, { [KEY('visits_1')]: 1 });
		await open(page, '/library');
		await page.clock.runFor(7000);
		await expect(page.getByTestId('pp-card')).toHaveCount(0);
		await page.clock.runFor(1500);
		await expect(page.getByTestId('pp-card')).toContainText('What do you enjoy talking about?');
		expect(await stored(page, KEY('last'))).not.toBeNull();
		expect(await stored(page, KEY('topics_count'))).toBe('1');
	});

	test('a new account (under one day) is never asked', async ({ page }) => {
		await seedFake(page, seed({ createdAt: { seconds: Math.floor((Date.now() - 3_600_000) / 1000), nanoseconds: 0 } }));
		await prefs(page, { [KEY('visits_1')]: 5 });
		await open(page, '/library');
		await page.clock.runFor(9000);
		await expect.poll(() => stored(page, KEY('visits_1'))).toBe('6');
		await expect(page.getByTestId('pp-card')).toHaveCount(0);
	});

	test('within 7 days of the last suggestion nothing is shown', async ({ page }) => {
		await seedFake(page, seed());
		await prefs(page, { [KEY('visits_1')]: 3, [KEY('last')]: Date.now() - 3 * DAY });
		await open(page, '/library');
		await page.clock.runFor(9000);
		await expect.poll(() => stored(page, KEY('visits_1'))).toBe('4');
		await expect(page.getByTestId('pp-card')).toHaveCount(0);
	});

	test('a field already shown twice or less than 30 days ago moves on to the next one', async ({ page }) => {
		await seedFake(page, seed());
		await prefs(page, { [KEY('visits_1')]: 3, [KEY('topics_count')]: 1, [KEY('topics_last')]: Date.now() - 10 * DAY });
		await open(page, '/library');
		await page.clock.runFor(9000);
		await expect(page.getByTestId('pp-card')).toContainText('What would you like to do with your new language?');
	});

	test('Inbox and Speak suggest a bio when the person already has a photo', async ({ page }) => {
		await seedFake(page, seed({ photoUrl: 'https://img.example/a.png' }, { rooms: [] }));
		await prefs(page, { [KEY('visits_5')]: 2 });
		await open(page, '/speak');
		await page.clock.runFor(9000);
		await expect(page.getByTestId('pp-card')).toContainText('Give people an easy way to say hello');
	});

	test('saving writes the field and removes the card; focus returns to the opener when the sheet is cancelled', async ({ page }) => {
		await seedFake(page, seed());
		await prefs(page, { [KEY('visits_1')]: 1 });
		await open(page, '/library');
		await page.clock.runFor(9000);
		await page.getByTestId('pp-action').focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('pp-sheet')).toBeVisible();
		await settle(page);
		const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(axe.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await expect(page.getByTestId('pp-save')).toBeDisabled();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('pp-sheet')).toHaveCount(0);
		await expect(page.getByTestId('pp-action')).toBeFocused();
		await page.getByTestId('pp-action').click();
		await page.getByTestId('pp-input').fill('Music, travel, Music, ');
		await page.getByTestId('pp-save').click();
		await expect(page.getByTestId('pp-sheet')).toHaveCount(0);
		await expect(page.getByTestId('pp-card')).toHaveCount(0);
		await expect.poll(async () => (await fake(page)).profileWrites.map((w: any) => w.public.topics ?? w.private.topics).filter(Boolean)).toEqual([['Music', 'travel']]);
	});

	test('the card is accessible; Not now hides it; Don\'t ask again is remembered', async ({ page }) => {
		await seedFake(page, seed());
		await prefs(page, { [KEY('visits_1')]: 1 });
		await open(page, '/library');
		await page.clock.runFor(9000);
		await expect(page.getByTestId('pp-card')).toBeVisible();
		await settle(page);
		const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(axe.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.getByTestId('pp-more').click();
		await page.getByTestId('pp-never').click();
		await expect(page.getByTestId('pp-card')).toHaveCount(0);
		expect(await stored(page, KEY('topics_disabled'))).toBe('true');
	});

	test('Not now closes the card without disabling it', async ({ page }) => {
		await seedFake(page, seed());
		await prefs(page, { [KEY('visits_1')]: 1 });
		await open(page, '/library');
		await page.clock.runFor(9000);
		await page.getByTestId('pp-dismiss').click();
		await expect(page.getByTestId('pp-card')).toHaveCount(0);
		expect(await stored(page, KEY('topics_disabled'))).toBeNull();
	});

	test('waits for the push dialog: nothing is scheduled while it is open', async ({ page }) => {
		await seedFake(page, seed({}, { pushSupported: true }));
		await prefs(page, { [KEY('visits_1')]: 5 });
		await page.clock.install({ time: Date.now() });
		await page.goto('/home');
		await page.clock.runFor(4000);
		await expect(page.getByTestId('push-prompt')).toBeVisible();
		await page.clock.runFor(20_000);
		expect(await stored(page, KEY('last'))).toBeNull();
		await expect(page.getByTestId('pp-card')).toHaveCount(0);
	});
});
