import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const me = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com', topics: ['music'], learningGoal: 'travel', doc: { bio: 'Hello', city: 'Lisbon', country: 'Portugal', photoUrl: 'https://img.example/a.png' } };
const other = { displayName: 'Bruno', email: 'bruno@private.example', city: 'Berlin', country: 'Germany', countryCode: 'DE', location: { latitude: 52.5, longitude: 13.4 }, bio: 'Guten Tag', targetLanguages: ['es'], languageLevels: { es: 'B1' }, topics: ['cooking'], xp: 450, streakDays: 7, followers: ['a'], following: ['b', 'c'] };
const seed = (extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'ana@example.com', profile: me } }, userDocs: { u2: other }, ...extra });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);

test.describe('profile routes', () => {
	test('/profile shows the signed-in person and routes to edit, settings and progress', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/profile');
		await expect(page.getByTestId('me-name')).toHaveText('Ana');
		await expect(page.getByTestId('edit-link')).toHaveAttribute('href', '/edit_profile');
		await expect(page.getByTestId('row-settings')).toHaveAttribute('href', '/settings');
		await expect(page.getByTestId('row-progress')).toHaveAttribute('href', '/journey');
	});

	test('guests see a sign-in prompt on /profile and /edit_profile; /complete-profile sends them to /home', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/profile');
		await expect(page.getByTestId('profile-guest')).toBeVisible();
		await page.goto('/edit_profile');
		await expect(page.getByTestId('form-guest')).toBeVisible();
		await page.goto('/complete-profile');
		await expect(page).toHaveURL(/\/home$/);
	});

	test("another person's profile never shows the email or the stored position, although the document has them", async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/profile/u2');
		await expect(page.getByTestId('pp-name')).toHaveText('Bruno');
		await expect(page.getByTestId('pp-xp')).toHaveText('450');
		await expect(page.getByTestId('pp-streak')).toHaveText('7');
		await expect(page.getByTestId('pp-langs')).toContainText('Spanish');
		const html = await page.content();
		for (const secret of ['bruno@private.example', '52.5', '13.4', 'latitude']) expect(html, secret).not.toContain(secret);
	});

	test('public profile sections: location, About Me, languages, lessons, badges and references', async ({ page }) => {
		const refs = [{ authorName: 'Carla', authorPhotoUrl: 'https://img.example/c.png', text: 'Patient and clear', rating: 5 }, { authorName: 'Dev', text: 'Fun to practice with', rating: 4 }];
		await seedFake(page, seed({ userDocs: { u2: { ...other, nativeLanguage: 'de', isOnline: true, createdAt: new Date().toISOString(), lessonsCompleted: 9, references: refs } } }));
		// A real 1x1 PNG: an unreachable photo makes the avatar fall back to initials (and removes the <img>).
		await page.route('https://img.example/**', (r) => r.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64') }));
		await page.goto('/profile-details/u2');
		await expect(page.getByTestId('pp-location')).toContainText('Berlin, Germany');
		await expect(page.getByRole('heading', { name: 'About Me' })).toBeVisible();
		await expect(page.getByTestId('pp-bio')).toHaveText('Guten Tag');
		await expect(page.getByTestId('pp-lang-native')).toContainText('German');
		await expect(page.getByTestId('pp-lang-learns')).toContainText('Spanish');
		await expect(page.getByTestId('pp-lang-learns')).toContainText('B1');
		await expect(page.getByTestId('pp-lessons')).toHaveText('9');
		await expect(page.getByTestId('pp-online')).toBeVisible();
		await expect(page.getByTestId('pp-new')).toBeVisible();
		await expect(page.getByRole('heading', { name: 'References' })).toBeVisible();
		await expect(page.getByTestId('pp-ref-count')).toHaveText('2');
		const list = page.getByTestId('pp-refs').getByRole('listitem');
		await expect(list).toHaveCount(2);
		await expect(list.first()).toContainText('Patient and clear');
		await expect(list.first()).toContainText('Carla');
		await expect(list.first().locator('img')).toHaveAttribute('src', 'https://img.example/c.png');
		await expect(page.getByTestId('pp-refs-empty')).toHaveCount(0);
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	});

	test('public profile hero: photo banner with the name over a scrim, badges under it, stacked full-width Follow and Message, stats card with icons; a broken or missing photo falls back to the gradient with the initial', async ({ page }) => {
		const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
		await seedFake(page, seed({ userDocs: { u2: { ...other, photoUrl: 'https://img.example/b.png', isOnline: true, lessonsCompleted: 4 } } }));
		await page.route('https://img.example/**', (r) => r.fulfill({ contentType: 'image/png', body: png }));
		await page.setViewportSize({ width: 360, height: 740 });
		await page.goto('/profile-details/u2');
		const hero = page.getByTestId('pp-hero');
		await expect(page.getByTestId('pp-cover')).toHaveAttribute('src', 'https://img.example/b.png');
		expect((await hero.boundingBox())?.height).toBeCloseTo(260, 0);
		await expect(hero.getByTestId('pp-name')).toHaveText('Bruno');
		await expect(page.getByTestId('pp-online')).toBeVisible();
		const f = await page.getByTestId('pp-follow').boundingBox();
		const m = await page.getByTestId('pp-message').boundingBox();
		expect(f!.width).toBeGreaterThan(300);
		expect(m!.width).toBeCloseTo(f!.width, 0);
		expect(m!.y).toBeGreaterThan(f!.y + f!.height - 1); // stacked
		await expect(page.getByTestId('pp-stats').locator('svg')).toHaveCount(3);
		await expect(page.getByTestId('pp-lessons')).toHaveText('4');
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		for (const theme of ['light', 'dark']) {
			await page.evaluate((th) => (document.documentElement.dataset.theme = th), theme);
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${theme} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});

	test('public profile hero without a usable photo: gradient with the initial', async ({ page }) => {
		await seedFake(page, seed({ userDocs: { u2: { ...other, photoUrl: 'https://img.example/missing.png' } } }));
		await page.route('https://img.example/**', (r) => r.abort());
		await page.goto('/profile-details/u2');
		await expect(page.getByTestId('pp-cover-blank')).toHaveText('B');
		await expect(page.getByTestId('pp-cover')).toHaveCount(0);
	});

	test('public profile empty states: no bio, no references, no badges, no location', async ({ page }) => {
		await seedFake(page, seed({ userDocs: { u2: { displayName: 'Eve', targetLanguages: ['fr'] } } }));
		await page.goto('/profile-details/u2');
		await expect(page.getByTestId('pp-bio')).toHaveText('No bio provided.');
		await expect(page.getByTestId('pp-refs-empty')).toHaveText('No references yet.');
		await expect(page.getByTestId('pp-ref-count')).toHaveCount(0);
		await expect(page.getByTestId('pp-online')).toHaveCount(0);
		await expect(page.getByTestId('pp-new')).toHaveCount(0);
		await expect(page.getByTestId('pp-location')).toHaveCount(0);
		await expect(page.getByTestId('pp-lang-native')).toHaveCount(0);
		await expect(page.getByTestId('pp-lessons')).toHaveText('0');
	});

	test('/profile/:ownId shows the own profile; /profile-details/:id shows the public view; unknown ids say so', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/profile/u1');
		await expect(page.getByTestId('me-name')).toHaveText('Ana');
		await page.goto('/profile-details/u2');
		await expect(page.getByTestId('pp-name')).toHaveText('Bruno');
		await page.goto('/profile-details/nobody');
		await expect(page.getByText('This profile is unavailable.')).toBeVisible();
	});

	test('edit profile writes only the AuthUpdateUser fields (no Premium field), regenerates keywords and syncs the Auth name', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/edit_profile');
		await page.getByTestId('pf-name').fill('Ana Maria');
		await page.getByTestId('pf-bio').fill('New bio');
		await page.getByTestId('pf-native').click();
		await page.getByTestId('pf-native-search').fill('spanish');
		await page.keyboard.press('Enter');
		await page.getByTestId('pf-add').click();
		await page.getByTestId('pf-add-search').fill('german');
		await page.keyboard.press('Enter');
		await page.getByTestId('pf-level-de').selectOption('B2 - Upper Intermediate');
		await page.getByTestId('pf-topic').fill('travel');
		await page.getByTestId('pf-topic').press('Enter');
		await page.getByTestId('pf-save').click();
		await expect(page).toHaveURL(/\/profile$/);
		const f = await fake(page);
		expect(f.profileUpdates).toHaveLength(1);
		const u = f.profileUpdates[0];
		expect(u.uid).toBe('u1');
		expect(Object.keys(u.fields).sort()).toEqual(['bio', 'city', 'country', 'displayName', 'languageLevels', 'learningGoal', 'nativeLanguage', 'searchKeywords', 'targetLanguages', 'topics']);
		expect(u.fields).toMatchObject({ displayName: 'Ana Maria', bio: 'New bio', nativeLanguage: 'es', targetLanguages: ['fr', 'de'], languageLevels: { fr: 'A1', de: 'B2 - Upper Intermediate' }, topics: ['music', 'travel'], city: 'Lisbon' });
		expect(u.fields.searchKeywords).toContain('ana maria');
		for (const k of ['isPremium', 'premiumType', 'premiumStatus', 'subscriptionExpiry', 'purchaseToken']) expect(u.fields).not.toHaveProperty(k);
		expect(f.authNames).toEqual(['Ana Maria']);
	});

	test('complete profile: a placeholder name is rejected; Skip saves only the name, Save adds the optional fields', async ({ page }) => {
		await seedFake(page, seed({ users: { u1: { email: 'a@b.c', profile: { ...me, displayName: 'New User' } } } }));
		await page.goto('/complete-profile');
		await page.getByTestId('pf-name').fill('New User');
		await page.getByTestId('pf-save').click();
		await expect(page.getByRole('alert')).toContainText('Please enter a name');
		await page.getByTestId('pf-name').fill('Ana Lopez');
		await page.getByTestId('pf-skip').click();
		await expect(page).toHaveURL(/\/home$/);
		const f = await fake(page);
		expect(Object.keys(f.profileUpdates[0].fields).sort()).toEqual(['displayName', 'searchKeywords']);
	});

	test('accessibility: axe finds no WCAG A/AA violations on the profile pages', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed());
		for (const url of ['/profile', '/profile/u2', '/edit_profile']) {
			await page.goto(url);
			await page.waitForTimeout(400);
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${url} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});
});

test('the static shell resolves a parameterised URL on the client (what the Hosting rewrite relies on)', async ({ page, request }) => {
	await seedFake(page, seed());
	const shell = await (await request.get('/_shell')).text();
	// Emulates Hosting: /profile/u2 is answered with the prerendered shell, not by the server's route.
	await page.route('**/profile/u2', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: shell }));
	await page.goto('/profile/u2');
	await expect(page.getByTestId('pp-name')).toHaveText('Bruno');
	await page.route('**/profile-details/u2', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: shell }));
	await page.goto('/profile-details/u2');
	await expect(page.getByTestId('pp-name')).toHaveText('Bruno');
});

test.describe('profile location (approximate only)', () => {
	test.use({ permissions: ['geolocation'], geolocation: { latitude: 33.57311, longitude: -7.58984 } });

	test('"Use my approximate location" saves the grid position, never the reading, and shows no coordinates', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/edit_profile');
		await page.getByTestId('pf-locate').click();
		await expect(page.getByTestId('pf-loc-saved')).toHaveText('Approximate location saved.');
		expect(await page.content()).not.toMatch(/33\.57|7\.58|33\.6|-7\.6/);
		await page.getByTestId('pf-country').selectOption('MA');
		await page.getByTestId('pf-save').click();
		await page.waitForURL('**/profile');
		const w = (await fake(page)).profileWrites.at(-1);
		expect(w.public).toMatchObject({ country: 'Morocco', countryCode: 'MA', coarseLocation: { $geo: { lat: 33.6, lng: -7.6 } } });
		expect(JSON.stringify(w)).not.toMatch(/33\.57|7\.58/);
	});
});
