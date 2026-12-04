import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c', doc: { xp: 1200 } };
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
/** Full user documents WITH private fields: the page must never show them. */
const user = (i: number, xp: number, lang = 'fr') => ({ displayName: `Learner ${i}`, xp, streakDays: i % 9, currentLanguage: lang, languageLevels: { [lang]: 'b1' }, email: `secret${i}@example.com`, city: 'Privateville', birthDate: '1990-01-01', photoUrl: null });
const many = Object.fromEntries([
	['u1', { ...user(0, 1200), displayName: 'Ana' }],
	...Array.from({ length: 70 }, (_, i) => [`p${String(i).padStart(2, '0')}`, user(i + 1, 5000 - i * 10)]),
	['s1', user(100, 1500)],
	['s2', user(101, 1100)],
	['de1', user(102, 1300, 'de')]
]);

test.describe('/leaderboard', () => {
	test('guests are asked to sign in', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/leaderboard');
		await expect(page.getByTestId('lb-guest')).toBeVisible();
	});

	test('my league lists the xp bracket best first; the zones and my row are marked; nobody\'s email or location is shown', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, allUsers: many });
		await page.goto('/leaderboard');
		await expect(page.getByTestId('lb-league')).toContainText('Silver'); // 1,200 xp
		const rows = page.getByTestId('lb-row');
		await expect(rows).toHaveCount(4); // the Silver bracket: s1 1500, de1 1300, Ana 1200, s2 1100
		expect(await rows.locator('.who b').allInnerTexts()).toEqual(['Learner 100', 'Learner 102', 'Ana', 'Learner 101']);
		await expect(page.getByTestId('lb-promo')).toBeVisible();
		await expect(rows.nth(2)).toHaveClass(/me/);
		await expect(rows.first()).toHaveAttribute('href', '/profile-details/s1');
		const text = await page.locator('main').innerText();
		expect(text).not.toMatch(/secret\d+@example\.com|Privateville|1990/);
		expect(await page.content()).not.toMatch(/secret\d+@example\.com|Privateville/);
	});

	test('the language tab lists learners of my language 50 at a time, and Load more keeps focus on the first new row', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, allUsers: many });
		await page.goto('/leaderboard');
		await page.getByTestId('lb-tab-language').click();
		await expect(page.getByRole('tab', { name: 'Learning FR' })).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByTestId('lb-row')).toHaveCount(50);
		await expect(page.getByTestId('lb-row').first().locator('.who b')).toHaveText('Learner 1');
		await page.getByTestId('lb-more').click();
		await expect(page.getByTestId('lb-row')).toHaveCount(50 + 23); // 70 + Ana + s1 + s2 = 73 learners of fr
		await expect(page.getByTestId('lb-row').nth(50)).toBeFocused();
		await expect(page.getByTestId('lb-more')).toHaveCount(0);
		const q = (await fake(page)).leaderboardQueries.filter((x: any) => x.q.kind === 'language');
		expect(q.map((x: any) => x.cursor)).toEqual([null, 50]);
		expect(q[0].q).toEqual({ kind: 'language', language: 'fr' });
	});

	test('league card: tier emoji, name, Current League, ladder pips with the current one tall; trophies for ranks 1 to 3, numbers after; zone banners with arrows', async ({ page }) => {
		const gold = Object.fromEntries([['u1', { ...user(0, 2550), displayName: 'Ana' }], ...Array.from({ length: 12 }, (_, i) => [`g${i}`, user(i + 1, 2600 + i * 10)])]);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, doc: { xp: 2550 } } } }, allUsers: gold });
		await page.goto('/leaderboard');
		const card = page.getByTestId('lb-league');
		await expect(card).toHaveAttribute('data-league', 'gold');
		await expect(card).toContainText('Gold');
		await expect(card).toContainText('Current League');
		await expect(card).toContainText('🥇');
		await expect(page.getByTestId('lb-pips').locator('i')).toHaveCount(6);
		await expect(page.getByTestId('lb-pips').locator('i.cur')).toHaveCount(1);
		const ranks = page.getByTestId('lb-rank');
		for (const n of [0, 1, 2]) await expect(ranks.nth(n).locator('svg')).toBeVisible();
		await expect(ranks.nth(0)).toHaveAttribute('data-trophy', '1');
		await expect(ranks.nth(3)).toHaveText('#4');
		await expect(ranks.nth(3).locator('svg')).toHaveCount(0);
		await expect(page.getByTestId('lb-promo').locator('svg')).toBeVisible();
		await expect(page.getByTestId('lb-demo')).toContainText('DEMOTION ZONE');
		await expect(page.getByTestId('lb-demo').locator('svg')).toBeVisible();
		await expect(page.getByTestId('lb-row').first().locator('.flag')).toHaveText('🇫🇷');
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		for (const theme of ['light', 'dark']) {
			await page.evaluate((th) => (document.documentElement.dataset.theme = th), theme);
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});

	test('accessibility: axe finds no WCAG A/AA violations', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, allUsers: many });
		await page.setViewportSize({ width: 360, height: 740 });
		await page.goto('/leaderboard');
		await expect(page.getByTestId('lb-row').first()).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
