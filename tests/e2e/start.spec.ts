import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { lsJson, ready, seedFake, test } from './helpers';

// The landing page's "Get started": language, level, then a first lesson as a guest.
test.use({ locale: 'en-US' });

const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const card = (id: string, difficulty: string, extra: Record<string, unknown> = {}) => ({ id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner: 'system_course', imageUrl: null, difficulty, genre: '', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: null, createdAtKind: 'missing', mediaKind: 'none', ...extra });
const mockCards = async (page: Page, lang: string, cards: unknown[]) => {
	await page.route('**/catalog/cards/*/*/head.json', (r) => r.fulfill({ json: [] }));
	await page.route(`**/catalog/cards/${lang}/all.json`, (r) => r.fulfill({ json: cards }));
};
const noLessons = async (page: Page) => {
	await page.route('**/catalog/cards/*/all.json', (r) => r.fulfill({ json: [] }));
	await page.route('**/catalog/cards/*/*/head.json', (r) => r.fulfill({ json: [] }));
};
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
const axe = async (page: Page, within?: string) => {
	await settle(page);
	const r = await (within ? new AxeBuilder({ page }).include(within) : new AxeBuilder({ page })).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
	expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
};
const theme = (page: Page, style: number) => page.addInitScript((s) => localStorage.setItem('flutter.appThemeStyle', String(s)), style);

test.describe('landing hero: Get started', () => {
	for (const [name, size] of [['phone 390px', { width: 390, height: 844 }], ['desktop 1440px', { width: 1440, height: 900 }]] as const) {
		test(`${name}: the button is directly below "Download on Android", visible without scrolling far, and needs no script`, async ({ page, request }) => {
			await page.setViewportSize(size);
			await page.goto('/');
			const android = page.getByRole('link', { name: 'Download on Android' });
			const start = page.getByTestId('get-started');
			await expect(start).toHaveText(/Get started/);
			await expect(start).toHaveAttribute('href', '/start');
			await expect(page.getByRole('link', { name: 'Download on App Store' })).toBeVisible(); // the store buttons stay
			const a = (await android.boundingBox())!;
			const s = (await start.boundingBox())!;
			expect(s.y).toBeGreaterThanOrEqual(a.y + a.height); // below, never beside
			expect(s.y - (a.y + a.height)).toBeLessThan(40); // directly below
			if (size.width === 1440) expect(s.y + s.height).toBeLessThan(size.height); // first screen on desktop
			else expect(s.y + s.height).toBeLessThan(size.height * 2); // within about one scroll on a phone
			const html = await (await request.get('/')).text();
			expect(html).not.toMatch(/<script[^>]+src=/); // the landing page stays script free: the flow is its own route
		});
	}

	for (const style of [0, 1, 2, 3]) {
		test(`axe is clean on the whole landing page in app theme ${style}`, async ({ page }) => {
			await theme(page, style);
			await page.goto('/');
			await expect(page.getByTestId('get-started')).toBeVisible();
			await axe(page);
		});
	}
});

test.describe('the quick start', () => {
	test('landing, language, level, then the lesson opens as a guest with the setup saved on the shared keys', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await mockCards(page, 'fr', [card('adv', 'Advanced'), card('mid', 'Intermediate'), card('first', 'Beginner')]);
		await page.goto('/');
		await page.getByTestId('get-started').click();
		await expect(page).toHaveURL(/\/start$/);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to learn?');
		await page.getByTestId('start-lang-fr').click();
		await expect(page.getByRole('heading', { level: 1 })).toContainText('What is your level in French');
		await expect(page.getByTestId('start-levels').getByRole('button')).toHaveText([/Beginner/, /Intermediate/, /Advanced/]);
		await page.getByTestId('start-level-beginner').click();
		await expect(page).toHaveURL(/\/lesson\/first$/);
		expect(await lsJson(page, 'guest_language_code')).toBe('fr');
		expect(await lsJson(page, 'guest_level_fr')).toBe('A1');
		expect(await lsJson(page, 'onboarding_guest_access')).toBe(true);
		// the session picks the setup up: /home is the home of French, not the onboarding
		await page.waitForTimeout(400);
		await page.goto('/home');
		await expect(page).toHaveURL(/\/home$/);
	});

	test('the lesson really opens: a French browser learns English and reads the first lesson', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await mockCards(page, 'en', [card('fx_story_en', 'Beginner', { language: 'en' })]);
		await page.addInitScript(() => Object.defineProperty(navigator, 'languages', { get: () => ['fr-FR', 'fr'] }));
		await page.goto('/start');
		await expect(page.getByTestId('start-lang-fr')).toHaveCount(0); // the browser's own language is left out
		await page.getByTestId('start-lang-en').click();
		await page.getByRole('button', { name: /Débutant|Beginner/ }).click();
		await expect(page).toHaveURL(/\/lesson\/fx_story_en$/);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('The Tall Man');
		await expect(page.locator('#lesson-text')).toContainText('Hello world.');
		expect(await lsJson(page, 'guest_language_code')).toBe('en');
	});

	test('Get started, lesson, Back: the Learn tab in the chosen language and level, no onboarding again, no page reload', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		const en = (id: string, difficulty: string) => card(id, difficulty, { language: 'en' });
		await page.route('**/catalog/cards/*/*/head.json', (r) => r.fulfill({ json: [] }));
		await page.route('**/catalog/cards/en/all.json', (r) => r.fulfill({ json: [en('fx_story_en', 'Beginner')] }));
		await page.route('**/catalog/cards/en/guided/head.json', (r) => r.fulfill({ json: [en('fx_story_en', 'Beginner'), en('more_one', 'Beginner')] }));
		await page.addInitScript(() => Object.defineProperty(navigator, 'languages', { get: () => ['fr-FR', 'fr'] }));
		await page.goto('/');
		await page.getByTestId('get-started').click();
		await page.getByTestId('start-lang-en').click();
		await page.getByRole('button', { name: /Débutant|Beginner/ }).click();
		await expect(page).toHaveURL(/\/lesson\/fx_story_en$/);
		await page.evaluate(() => ((window as any).__stillHere = true)); // lost on a full page load
		await page.getByTestId('reader-exit').click();
		await expect(page).toHaveURL(/\/home$/); // the Learn tab, not the landing page
		expect(await page.evaluate(() => (window as any).__stillHere)).toBe(true);
		await expect(page.getByTestId('learning-language')).toContainText(/English|Anglais/);
		await expect(page.getByTestId('learning-language')).toContainText('A1');
		await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
		await expect(page.getByTestId('lesson-card').first()).toBeVisible();
		await expect(page.getByTestId('guest-banner')).toBeVisible(); // a guest, in the app, with the same header as everybody
	});

	test('the level decides the lesson: intermediate and advanced save B1 and C1', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await mockCards(page, 'fr', [card('adv', 'Advanced'), card('mid', 'Intermediate'), card('first', 'Beginner')]);
		await page.goto('/start');
		await page.getByTestId('start-lang-fr').click();
		await page.getByTestId('start-level-intermediate').click();
		await expect(page).toHaveURL(/\/lesson\/mid$/);
		expect(await lsJson(page, 'guest_level_fr')).toBe('B1');
		await page.goto('/start');
		await page.getByTestId('start-lang-fr').click();
		await page.getByTestId('start-level-advanced').click();
		await expect(page).toHaveURL(/\/lesson\/adv$/);
		expect(await lsJson(page, 'guest_level_fr')).toBe('C1');
	});

	test('the language list is searchable, popular languages come first and the browser language is left out', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/start');
		const list = page.getByTestId('start-languages');
		await expect(page.getByTestId('start-lang-en')).toHaveCount(0); // the browser is English
		await expect(list.getByRole('button').first()).toHaveText(/Spanish/); // the app's own order: Spanish, French, German ...
		await page.getByTestId('start-search').fill('jap');
		await expect(list.getByRole('button')).toHaveText([/Japanese/]);
		await page.getByTestId('start-search').fill('zzzz');
		await expect(page.getByTestId('start-none')).toHaveText('No languages found');
	});

	test('a language with no bundled lesson goes to /home with the setup saved, never a dead end', async ({ page }) => {
		await noLessons(page);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/start');
		await page.getByTestId('start-lang-es').click();
		await page.getByTestId('start-level-intermediate').click();
		await expect(page).toHaveURL(/\/home$/);
		expect(await lsJson(page, 'guest_language_code')).toBe('es');
		expect(await lsJson(page, 'guest_level_es')).toBe('B1');
		await page.waitForTimeout(500);
		await expect(page).toHaveURL(/\/home$/); // the saved setup keeps the guest on the app, not back on a start screen
	});

	test('a language whose lessons are all above the level falls back to /home', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await mockCards(page, 'fr', [card('adv', 'Advanced')]);
		await page.goto('/start');
		await page.getByTestId('start-lang-fr').click();
		await page.getByTestId('start-level-beginner').click();
		await expect(page).toHaveURL(/\/home$/);
	});

	test('keyboard only: type, Tab to a language, Enter, the level heading has focus, Tab and Enter on a level', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await mockCards(page, 'fr', [card('first', 'Beginner')]);
		await page.goto('/start');
		await expect(page.getByTestId('start-search')).toBeFocused();
		await page.keyboard.type('french');
		await page.keyboard.press('Enter'); // one match: Enter picks it
		const heading = page.getByRole('heading', { level: 1 });
		await expect(heading).toContainText('What is your level in French');
		await expect(heading).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.getByTestId('start-level-beginner')).toBeFocused();
		await page.keyboard.press('Shift+Tab');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		await expect(page.getByTestId('start-level-intermediate')).toBeFocused();
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		await expect(page.getByTestId('start-back')).toBeFocused();
		await page.keyboard.press('Enter'); // back to the languages
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('What do you want to learn?');
		await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
		await page.getByTestId('start-lang-fr').focus();
		await page.keyboard.press('Enter');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/lesson\/first$/);
	});

	test('the funnel is recorded with the onboarding steps and the lesson view', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await mockCards(page, 'fr', [card('first', 'Beginner')]);
		await page.goto('/start');
		await page.getByTestId('start-lang-fr').click();
		await page.getByTestId('start-level-beginner').click();
		await expect(page).toHaveURL(/\/lesson\/first$/);
		await page.waitForFunction(() => !!(window as any).__flulyAnalytics);
		await page.evaluate(() => (window as any).__flulyAnalytics.flush());
		const rows = (await fake(page)).analytics.flatMap((b: { payload: { rows: string } }) => JSON.parse(b.payload.rows)) as Array<{ event: string; detail?: string }>;
		const seen = (e: string, d?: string) => rows.some((r) => r.event === e && (d === undefined || r.detail === d));
		expect(seen('onboardingStarted')).toBe(true);
		expect(seen('stepViewed', 'targetLanguage')).toBe(true);
		expect(seen('stepCompleted', 'targetLanguage')).toBe(true);
		expect(seen('language', 'fr')).toBe(true);
		expect(seen('level', 'a1')).toBe(true);
		expect(seen('stepCompleted', 'firstActivity')).toBe(true);
		expect(seen('onboardingCompleted')).toBe(true);
	});

	test('a signed-in person goes to the app', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'ana@example.com', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com' } } } });
		await page.addInitScript(() => localStorage.setItem('fluly_web.signed_in', '1'));
		await page.goto('/start');
		await expect(page).toHaveURL(/\/home$/);
	});

	for (const style of [0, 1, 2, 3]) {
		test(`axe is clean on both steps in app theme ${style}, at 390px`, async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			await theme(page, style);
			await seedFake(page, { sessionUid: null, users: {} });
			await page.goto('/start');
			await expect(page.getByTestId('start-lang-fr')).toBeVisible();
			await axe(page);
			await page.getByTestId('start-lang-fr').click();
			await expect(page.getByTestId('start-levels')).toBeVisible();
			await axe(page);
		});
	}
});

test.describe('after the first lesson (guest)', () => {
	test('the completion block offers the next lesson of the saved language and level, and a soft sign-up nudge', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		const en = (id: string, difficulty: string) => card(id, difficulty, { language: 'en' });
		await mockCards(page, 'en', [en('fx_story_en', 'A1'), en('second', 'A1'), en('hard', 'C1')]);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		const next = page.getByTestId('finish-next');
		await expect(next).toHaveAttribute('href', '/lesson/second');
		await expect(next).toContainText('Next lesson');
		await expect(next).toContainText('Lesson second');
		await expect(page.getByTestId('finish-signup')).toContainText('Sign up to save your progress');
		await next.focus();
		await expect(next).toBeFocused(); // a real link a keyboard reaches
		await page.getByTestId('finish-explore').click(); // Explore lessons: the Learn tab, client side
		await expect(page).toHaveURL(/\/home$/);
		await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
	});

	test('the nudge opens the sign-in dialog, does not block, and a lesson with nothing next shows no Next lesson', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await mockCards(page, 'en', [card('fx_story_en', 'A1', { language: 'en' })]); // this lesson alone: nothing to offer next
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.waitForTimeout(500);
		await expect(page.getByTestId('finish-next')).toHaveCount(0);
		await page.getByTestId('finish-signup-btn').click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page.getByTestId('finish-btn')).toBeVisible();
	});

	test('signed in: no sign-up nudge', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'ana@example.com', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'en', targetLanguages: ['en'], languageLevels: { en: 'A1' }, displayName: 'Ana', email: 'ana@example.com' } } } });
		await page.addInitScript(() => localStorage.setItem('fluly_web.signed_in', '1'));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect(page.getByTestId('finish-signup')).toHaveCount(0);
	});
});
