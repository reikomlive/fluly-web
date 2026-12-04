import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const person = (name: string, o: object = {}) => ({ displayName: name, email: `${name}@secret.example`, city: 'Hidden', birthDate: '1990-01-01', location: { latitude: 1, longitude: 2 }, nativeLanguage: 'fr', targetLanguages: ['en'], topics: [], ...o });
const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p${String(i).padStart(2, '0')}`, person(`Person${i}`, i === 3 ? { isOnline: true, topics: ['Travel'], references: [{}] } : {})]));
const seed = (extra: Record<string, unknown> = {}, doc: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, doc } } }, allUsers: { ...many, u1: person('Ana') }, ...extra });

test.describe('/people', () => {
	test('guests are asked to sign in', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/people');
		await expect(page.getByTestId('pp-guest')).toBeVisible();
	});

	test('people who speak or learn my language, 15 per page, without me and without private fields', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/people');
		await expect(page.getByTestId('pp-card')).toHaveCount(15);
		await page.getByTestId('pp-more').click();
		await expect(page.getByTestId('pp-card')).toHaveCount(20);
		await expect(page.getByTestId('pp-more')).toHaveCount(0);
		const html = await page.content();
		expect(html).not.toMatch(/@secret\.example|Hidden|1990-01-01|latitude/);
		await expect(page.locator('main')).not.toContainText('Ana');
	});

	test('filters: language, online only, has reviews and topic', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/people');
		await expect(page.getByTestId('pp-card')).toHaveCount(15);
		await page.getByTestId('pp-online').check();
		await expect(page.getByTestId('pp-card')).toHaveCount(1);
		await page.getByTestId('pp-online').uncheck();
		await page.getByTestId('pp-reviews').check();
		await expect(page.getByTestId('pp-card')).toHaveCount(1);
		await page.getByTestId('pp-reviews').uncheck();
		await page.getByTestId('pp-topic').selectOption('Travel');
		await expect(page.getByTestId('pp-card')).toHaveCount(1);
		await page.getByTestId('pp-topic').selectOption('');
		await page.getByTestId('pp-language').selectOption('de');
		await expect(page.getByTestId('pp-empty')).toBeVisible();
	});

	test('follow writes both documents; the message button opens the conversation; blocked people are not listed', async ({ page }) => {
		await seedFake(page, seed({}, { blockedUsers: ['p00', 'p01'], following: [] }));
		await page.goto('/people');
		await expect(page.getByTestId('pp-card')).toHaveCount(15);
		await expect(page.locator('main')).not.toContainText('Person0');
		await page.getByTestId('pp-follow').first().click();
		await expect(page.getByTestId('pp-follow').first()).toHaveText('Following');
		expect((await fake(page)).followWrites).toEqual([{ me: 'u1', target: 'p02', follow: true }]);
		await expect(page.getByTestId('pp-message').first()).toHaveAttribute('href', '/inbox?with=p02');
	});

	test('the practice partner gender preference filters and can be widened (and is saved)', async ({ page }) => {
		await seedFake(page, seed({ allUsers: { f1: person('Fiona', { gender: 'female' }), m1: person('Mike', { gender: 'male' }) } }, { practicePartnerGenderPreference: 'female' }));
		await page.goto('/people');
		await expect(page.getByTestId('pp-card')).toHaveCount(1);
		await expect(page.getByTestId('pp-pref')).toBeVisible();
		await page.getByTestId('pp-broaden').click();
		await expect(page.getByTestId('pp-card')).toHaveCount(2);
		expect((await fake(page)).profileUpdates.at(-1).fields).toEqual({ practicePartnerGenderPreference: 'any', prefersSimilarAgePracticePartners: false });
	});

	test('the Practice partners chip opens a sheet; Apply saves the preference and filters; focus returns to the chip', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed({ allUsers: { f1: person('Fiona', { gender: 'female' }), m1: person('Mike', { gender: 'male' }) } }));
		await page.goto('/people');
		await expect(page.getByTestId('pp-card')).toHaveCount(2);
		await expect(page.getByTestId('pp-partners')).toHaveText('Practice partners');
		await page.getByTestId('pp-partners').click();
		const sheet = page.getByTestId('pp-pref-sheet');
		await expect(sheet).toContainText('Practice partner suggestions');
		await expect(sheet).toContainText('A specific gender choice only includes people who shared their gender.');
		await expect(page.getByTestId('pp-pref-any')).toHaveAttribute('aria-pressed', 'true');
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.getByTestId('pp-pref-other').click();
		await page.getByTestId('pp-pref-male').click();
		await page.getByTestId('pp-pref-apply').click();
		await expect(sheet).toHaveCount(0);
		await expect(page.getByTestId('pp-card')).toHaveCount(1);
		await expect(page.getByTestId('pp-card')).toContainText('Mike');
		await expect(page.getByTestId('pp-partners')).toBeFocused();
		expect((await fake(page)).profileUpdates.at(-1).fields).toEqual({ practicePartnerGenderPreference: 'male', prefersSimilarAgePracticePartners: false });
		await page.getByTestId('pp-partners').click();
		await expect(page.getByTestId('pp-pref-male')).toHaveAttribute('aria-pressed', 'true');
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(page.getByTestId('pp-partners')).toBeFocused();
		await expect(page.getByTestId('pp-card')).toHaveCount(1);
	});

	test('accessibility: axe finds no WCAG A/AA violations', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed());
		await page.goto('/people');
		await expect(page.getByTestId('pp-card').first()).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('/people Nearby (approximate positions only)', () => {
	const gp = (lat: number, lng: number) => ({ latitude: lat, longitude: lng });
	const nearbySeed = (doc: Record<string, unknown>) =>
		seed({ allUsers: { u1: person('Ana'), n1: person('Nina', { coarseLocation: gp(33.8, -7.4), countryCode: 'MA' }), n2: person('Omar', { location: gp(33.5731, -7.5898), countryCode: 'MA' }), f1: person('Far', { coarseLocation: gp(48.8, 2.4), countryCode: 'FR' }) } }, doc);

	test('the Nearby button lists people in my 300 km area, never shows a position, and asks the backend with the coarse centre', async ({ page }) => {
		await seedFake(page, nearbySeed({ coarseLocation: gp(33.6, -7.6), countryCode: 'MA' }));
		await page.goto('/people');
		await expect(page.getByTestId('pp-card')).toHaveCount(3);
		await page.getByTestId('pp-nearby').click();
		await expect(page.getByTestId('pp-card')).toHaveCount(2);
		await expect(page.getByTestId('pp-nearby')).toHaveAttribute('aria-pressed', 'true');
		const html = await page.content();
		expect(html).not.toMatch(/33\.8|33\.57|latitude|@secret\.example/);
		const q = (await fake(page)).communityLog.find((x: any) => x.op === 'getNearbyPeople').args;
		expect(q).toMatchObject({ me: 'u1', center: { lat: 33.6, lng: -7.6 }, countryCode: 'MA' });
		await page.getByTestId('pp-nearby').click();
		await expect(page.getByTestId('pp-card')).toHaveCount(3);
	});

	test('a legacy exact position in the own document is snapped before it is used', async ({ page }) => {
		await seedFake(page, nearbySeed({ location: gp(33.57311, -7.58984), countryCode: 'MA' }));
		await page.goto('/people');
		await page.getByTestId('pp-nearby').click();
		await expect(page.getByTestId('pp-card')).toHaveCount(2);
		const q = (await fake(page)).communityLog.find((x: any) => x.op === 'getNearbyPeople').args;
		expect(q.center).toEqual({ lat: 33.6, lng: -7.6 });
	});

	test('without a country or position it says how to set one and asks for no people', async ({ page }) => {
		await seedFake(page, nearbySeed({}));
		await page.goto('/people');
		await page.getByTestId('pp-nearby').click();
		await expect(page.getByTestId('pp-nearby-setup')).toContainText('Add your country or approximate location to your profile');
		await expect(page.getByTestId('pp-empty')).toBeVisible();
	});
});
