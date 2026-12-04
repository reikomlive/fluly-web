import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

const card = (id: string, lang: string, difficulty = 'A1') => ({
	id, title: `Lesson ${id}`, language: lang, type: 'text', owner: 'system_storybooks', imageUrl: null, difficulty, genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z',
	createdAtKind: 'string', mediaKind: 'none', sample: 'bonjour le monde'
});
async function mockLang(page: Page, lang: string, cards: ReturnType<typeof card>[]) {
	await page.route(`**/catalog/cards/${lang}/manifest.json`, (r) => r.fulfill({ json: { language: lang, total: cards.length, pageSize: 50, sections: { stories: { count: cards.length, pages: 1 } } } }));
	await page.route(`**/catalog/cards/${lang}/pool.json`, (r) => r.fulfill({ json: cards }));
	await page.route(`**/catalog/cards/${lang}/all.json`, (r) => r.fulfill({ json: cards }));
	await page.route(`**/catalog/cards/${lang}/stories/head.json`, (r) => r.fulfill({ json: cards }));
}
const word = (w: string, status: number, language = 'fr') => ({ word: w, baseForm: w, language, translation: `t-${w}`, status, timesEncountered: 1, reviewCount: 1, stability: 2, difficulty: 5, lastReviewed: '2026-01-01T00:00:00.000Z', createdAt: '2025-12-01T00:00:00.000Z', dueAt: '2099-01-01T00:00:00.000Z', userId: 'u1' });
const profile = { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'B1' } };
const signedIn = (extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, vocab: { u1: { a: word('a', 1), b: word('b', 3), c: word('c', 0), d: word('d', 2, 'es') } }, ...extra });
const guest = (page: Page, lang = 'fr', level = 'A1') =>
	page.addInitScript(([l, lv]) => {
		localStorage.setItem('flutter.guest_language_code', JSON.stringify(l));
		localStorage.setItem(`flutter.guest_level_${l}`, JSON.stringify(lv));
	}, [lang, level]);
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);

test.describe('home header', () => {
	test('signed in: language code, level and the count towards the next milestone', async ({ page }) => {
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('a1_story', 'fr')]);
		await page.goto('/home');
		await expect(page.getByTestId('language-code')).toHaveText('FR');
		await expect(page.getByTestId('learning-language')).toContainText('B1');
		await expect(page.getByTestId('learning-language')).toContainText('Intermediate');
		await expect(page.getByTestId('words-goal')).toHaveText('2 / 500 words');
		await expect(page.getByTestId('header-signin')).toHaveCount(0);
	});

	test('guest: "Start learning"; one Sign in (the banner), none in the header', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await mockLang(page, 'fr', [card('a1_story', 'fr')]);
		await page.goto('/home');
		await expect(page.getByTestId('words-goal')).toHaveText('Start learning');
		await expect(page.getByTestId('header-signin')).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(1);
		await page.getByTestId('guest-banner').getByRole('button', { name: 'Sign in' }).click();
		await expect(page.locator('dialog[open]')).toBeVisible();
	});

	test('search filters the loaded lessons by title', async ({ page }) => {
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('alpha', 'fr'), card('beta', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('home-search').click();
		await page.getByTestId('home-search-input').fill('alph');
		await expect(page.getByTestId('search-results').getByTestId('lesson-card')).toHaveCount(1);
		await expect(page.getByTestId('search-results')).toContainText('Lesson alpha');
	});
});

test.describe('change language', () => {
	test('signed in: the list excludes the native language, marks the current one, writes the user document and reloads the content in place', async ({ page }) => {
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await mockLang(page, 'es', [card('es_story', 'es')]);
		await page.goto('/home');
		await expect(page.locator('body')).toContainText('Lesson fr_story');
		await page.evaluate(() => ((window as any).__noReload = true));
		await page.getByTestId('change-language').click();
		const dlg = page.getByTestId('language-dialog');
		await expect(dlg).toBeVisible();
		await expect(dlg.getByTestId('pick-en')).toHaveCount(0);
		await expect(dlg.getByTestId('pick-fr')).toHaveAttribute('aria-current', 'true');
		await dlg.getByTestId('language-search').fill('span');
		await expect(dlg.getByTestId('language-list').getByRole('button')).toHaveCount(1);
		await dlg.getByTestId('pick-es').click();
		await expect(dlg).toHaveCount(0);
		await expect(page.getByTestId('language-code')).toHaveText('ES');
		await expect(page.getByTestId('learning-language')).toContainText('A1');
		await expect(page.locator('body')).toContainText('Lesson es_story');
		expect(await page.evaluate(() => (window as any).__noReload)).toBe(true);
		const last = (await fake(page)).profileUpdates.at(-1);
		expect(last).toEqual({ uid: 'u1', fields: { currentLanguage: 'es', targetLanguages: ['fr', 'es'], languageLevels: { fr: 'B1', es: 'A1' } } });
		await expect(page).toHaveURL(/\/home/);
	});

	test('guest: the guest language preference changes and Home shows the other language', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await mockLang(page, 'es', [card('es_story', 'es')]);
		await page.goto('/home');
		await page.getByTestId('change-language').click();
		await page.getByTestId('pick-es').click();
		await expect(page.getByTestId('language-code')).toHaveText('ES');
		await expect(page.locator('body')).toContainText('Lesson es_story');
		expect(await page.evaluate(() => localStorage.getItem('flutter.guest_language_code'))).toBe('"es"');
		await expect(page).toHaveURL(/\/home/);
	});

	test('the dialog is accessible', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('change-language').click();
		await expect(page.getByTestId('language-dialog')).toBeVisible();
		// axe measures colours: a modal still fading in is blended with the page behind it and fails color-contrast by accident
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('change level', () => {
	test('A1 applies directly', async ({ page }) => {
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('level-button').click();
		await expect(page.getByTestId('level-progress')).toContainText('4 / 6');
		await expect(page.getByTestId('level-opt-3')).toHaveAttribute('aria-current', 'true');
		await page.getByTestId('level-opt-0').click();
		await expect(page.getByTestId('level-sheet')).toHaveCount(0);
		await expect(page.getByTestId('learning-language')).toContainText('A1');
		expect((await fake(page)).profileUpdates.at(-1)).toEqual({ uid: 'u1', fields: { languageLevels: { fr: 'a1' } } });
	});

	test('another level asks first: Just switch writes it', async ({ page }) => {
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('level-button').click();
		await page.getByTestId('level-opt-4').click();
		await expect(page.getByTestId('level-confirm')).toContainText('You selected B2 - Upper Intermediate.');
		await page.getByTestId('level-switch').click();
		await expect(page.getByTestId('learning-language')).toContainText('B2');
		expect((await fake(page)).profileUpdates.at(-1)).toEqual({ uid: 'u1', fields: { languageLevels: { fr: 'B2' } } });
	});

	test('Take Test opens the placement test for that level, See Progress opens /progress', async ({ page }) => {
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('level-button').click();
		await page.getByTestId('level-opt-5').click();
		await page.getByTestId('level-test').click();
		await expect(page).toHaveURL(/\/placement-test\?lang=fr&level=C1/);
		await page.goto('/home');
		await page.getByTestId('level-button').click();
		await page.getByTestId('level-see-progress').click();
		await expect(page).toHaveURL(/\/progress$/);
	});

	test('guests see the levels read-only with a sign-in prompt', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page, 'fr', 'A2');
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('level-button').click();
		await expect(page.getByTestId('level-guest')).toBeVisible();
		await expect(page.getByTestId('level-list').getByRole('button')).toHaveCount(0);
		await page.getByTestId('level-signin').click();
		await expect(page.locator('dialog[open]')).toBeVisible();
	});

	for (const [name, size] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]] as const)
		test(`${name}: a tap outside the sheet closes it; a tap inside does not`, async ({ page }) => {
			await page.setViewportSize(size);
			await seedFake(page, signedIn());
			await mockLang(page, 'fr', [card('fr_story', 'fr')]);
			await page.goto('/home');
			await page.getByTestId('level-button').click();
			const sheet = page.getByTestId('level-sheet');
			await expect(sheet).toBeVisible();
			await sheet.getByRole('heading').click();
			await expect(sheet).toBeVisible();
			await page.mouse.click(8, 8);
			await expect(sheet).toHaveCount(0);
			await expect(page.getByTestId('level-button')).toBeFocused();
		});

	test('the sheet is accessible', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('level-button').click();
		await expect(page.getByTestId('level-sheet')).toBeVisible();
		// axe measures colours: a panel still fading in is blended with the page behind it and fails color-contrast by accident
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('menu', () => {
	const LINKS: Array<[string, string]> = [['leaderboard', '/leaderboard'], ['premium', '/premium'], ['profile', '/profile'], ['settings', '/settings'], ['progress', '/progress'], ['journey', '/journey']];

	test('desktop: a popover with every link, Escape closes it and returns focus', async ({ page }) => {
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('home-menu').click();
		const pop = page.getByTestId('home-menu-pop');
		await expect(pop).toBeVisible();
		for (const [id, href] of LINKS) await expect(pop.getByTestId(`menu-${id}`)).toHaveAttribute('href', href);
		await page.keyboard.press('Escape');
		await expect(pop).toHaveCount(0);
		await expect(page.getByTestId('home-menu')).toBeFocused();
		await page.getByTestId('home-menu').click();
		await page.getByTestId('menu-settings').click();
		await expect(page).toHaveURL(/\/settings$/);
	});

	test('phone: a bottom sheet with the same links', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 800 });
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('home-menu').click();
		const sheet = page.getByTestId('home-menu-sheet');
		await expect(sheet).toBeVisible();
		for (const [id, href] of LINKS) await expect(sheet.getByTestId(`menu-${id}`)).toHaveAttribute('href', href);
	});

	test('phone: one menu button on Home; it also carries the website links', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 800 });
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await expect(page.locator('#menuToggle')).toBeHidden();
		await page.getByTestId('home-menu').click();
		const sheet = page.getByTestId('home-menu-sheet');
		await expect(sheet.getByTestId('menu-site-groups')).toHaveAttribute('href', '/community');
		await expect(sheet.getByTestId('menu-site-blog')).toBeVisible();
		// other app pages keep the site menu button
		await page.goto('/library');
		await expect(page.locator('#menuToggle')).toBeVisible();
	});

	test('desktop: the website links stay in the header, not in the menu', async ({ page }) => {
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('home-menu').click();
		await expect(page.getByTestId('home-menu-pop').getByTestId('menu-site-blog')).toBeHidden();
	});

	test('the menu button turns gold for Premium', async ({ page }) => {
		await seedFake(page, signedIn({ users: { u1: { email: 'a@b.c', profile: { ...profile, isPremium: true } } } }));
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await expect(page.getByTestId('home-menu')).toHaveClass(/gold/);
	});

	test('the open popover is accessible', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('fr_story', 'fr')]);
		await page.goto('/home');
		await page.getByTestId('home-menu').click();
		await expect(page.getByTestId('home-menu-pop')).toBeVisible();
		// axe measures colours: a panel still fading in is blended with the page behind it and fails color-contrast by accident
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});

	test('the row (language, level, search, menu) sits in the site header, one top bar, on desktop and phone; it is gone on other screens', async ({ page }) => {
		await seedFake(page, signedIn());
		await mockLang(page, 'fr', [card('alpha', 'fr')]);
		for (const [w, h] of [[1280, 800], [360, 740]] as const) {
			await page.setViewportSize({ width: w, height: h });
			await page.goto('/home');
			const bar = page.locator('header.site-header');
			for (const id of ['change-language', 'level-button', 'home-search', 'home-menu']) await expect(bar.getByTestId(id)).toBeVisible();
			const x = async (id: string) => (await bar.getByTestId(id).boundingBox())!.x;
			if (w === 1280) {
				// Fluly, the selector, the tab links, then search and the menu
				const learn = (await bar.getByRole('link', { name: 'Learn' }).boundingBox())!.x;
				expect(await x('level-button')).toBeLessThan(learn);
				expect(learn).toBeLessThan(await x('home-search'));
				const nav = (await bar.locator('.main-nav').boundingBox())!;
				expect(Math.abs(nav.x + nav.width / 2 - 640)).toBeLessThan(2); // the links sit in the centre
			}
			expect(await x('change-language')).toBeLessThan(await x('home-search'));
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		}
		await page.getByTestId('tab-library').click();
		await expect(page).toHaveURL(/\/library$/);
		await expect(page.locator('[data-testid="home-header"], [data-testid="home-header-tools"]')).toHaveCount(0);
	});

	test('guests: Filters and Sign in share one row, on desktop and on a phone', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await mockLang(page, 'fr', [card('a1_story', 'fr')]);
		for (const [w, h] of [[1100, 700], [390, 700]] as const) {
			await page.setViewportSize({ width: w, height: h });
			await page.goto('/home');
			const f = (await page.getByTestId('hf-open').boundingBox())!;
			const b = (await page.getByTestId('guest-banner').getByRole('button', { name: 'Sign in' }).boundingBox())!;
			expect(Math.abs(f.y + f.height / 2 - (b.y + b.height / 2))).toBeLessThan(12);
			expect(b.x).toBeGreaterThan(f.x + f.width);
		}
	});
});
