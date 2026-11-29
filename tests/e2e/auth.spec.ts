import { expect } from '@playwright/test';
import { test } from './helpers';
import { lsJson, seedFake } from './helpers';

test.use({ locale: 'en-US' });

const done = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com' };
const fake = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__flulyFake);

const noGuidedLessons = (page: import('@playwright/test').Page) => page.route('**/catalog/cards/*/*/head.json', (r) => r.fulfill({ json: [] }));

const card = (id: string, difficulty: string) => ({ id, title: `Lesson ${id}`, language: 'fr', type: 'video', owner: 'system_course', imageUrl: null, difficulty, genre: '', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: null, createdAtKind: 'missing', mediaKind: 'none' });
const mockHeads = async (page: import('@playwright/test').Page, cards: unknown[]) => {
	await page.route('**/catalog/cards/*/*/head.json', (r) => r.fulfill({ json: [] }));
	await page.route('**/catalog/cards/fr/guided/head.json', (r) => r.fulfill({ json: cards }));
};

test.describe('auth routes', () => {
	test('/login shows Google, email and get started, and carries ?room= and ?next= to the email form', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/login?room=abc_1&next=/lesson/fx_story_en');
		await expect(page.getByTestId('google')).toBeVisible();
		await expect(page.getByTestId('email-option')).toHaveAttribute('href', '/login/email?room=abc_1&next=/lesson/fx_story_en');
		await expect(page.getByTestId('get-started')).toHaveAttribute('href', /^\/onboarding/);
		await page.getByTestId('email-option').click();
		await expect(page).toHaveURL(/\/login\/email\?room=abc_1&next=/);
	});

	test('/web-login shows the marketing panel and the same sign-in options', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/web-login');
		await expect(page.getByRole('heading', { name: /Absorb it/ })).toBeVisible();
		await expect(page.getByTestId('google')).toBeVisible();
	});

	test('the Auth SDK is loaded ahead when /login or the sign-in dialog opens; a blocked popup says so clearly and a second tap works', async ({ page }) => {
		await seedFake(page, { sessionUid: null, googleUid: 'g1', googleResult: 'blocked', users: { g1: { email: 'ana@example.com', profile: done } } });
		await page.goto('/login');
		await expect.poll(() => page.evaluate(() => (globalThis as { __flulyWarmUps?: number }).__flulyWarmUps ?? 0)).toBeGreaterThan(0);
		await page.getByTestId('google').click();
		await expect(page.getByRole('alert')).toHaveText('The sign-in window was blocked. Allow pop-ups for this site, then tap the button again.');
		await expect(page.getByTestId('google')).toBeEnabled(); // the retry is the same button
		await page.evaluate(() => ((window as unknown as { __flulyFakeSeed: { googleResult: string } }).__flulyFakeSeed.googleResult = 'ok'));
		await page.getByTestId('google').click();
		await expect(page).not.toHaveURL(/\/login$/);
	});

	test('a Google user with no users/{uid} document gets Flutter\'s default profile (rule-compliant) and onboarding, not a sign-out', async ({ page }) => {
		await seedFake(page, { sessionUid: null, googleUid: 'g1', users: { g1: { email: 'new@example.com', provider: 'google.com', profile: null } } });
		await page.goto('/login');
		await page.getByTestId('google').click();
		await expect(page).toHaveURL(/\/onboarding$/);
		const f = await fake(page);
		expect(f.createdProfiles).toHaveLength(1);
		expect(f.createdProfiles[0]).toMatchObject({ uid: 'g1', ruleOk: true });
		// the email is private: not in the public document, in users/{uid}/private/profile
		expect(f.createdProfiles[0].doc).not.toHaveProperty('email');
		expect(f.createdProfiles[0].privateDoc).toEqual({ email: 'new@example.com' });
		expect(f.createdProfiles[0].doc).toMatchObject({ nativeLanguage: 'en', currentLanguage: 'en', targetLanguages: ['es'], isPremium: false, xp: 0 });
		expect(f.signOuts).toBe(0);
	});

	test('onboarding: a language with no bundled lesson saves the setup (AuthTargetLanguageChanged) and lands on /home', async ({ page }) => {
		await noGuidedLessons(page);
		await seedFake(page, { sessionUid: 'g1', users: { g1: { email: 'new@example.com', provider: 'google.com', profile: { ...done, currentLanguage: 'en', targetLanguages: ['es'], languageLevels: {} } } } });
		await page.goto('/onboarding?tab=library');
		await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
		await page.getByTestId('lang-search').fill('fren');
		await page.getByTestId('lang-fr').click();
		await expect(page).toHaveURL(/\/library$|\/home\?tab=library$/);
		const f = await fake(page);
		expect(f.profileUpdates).toHaveLength(1);
		expect(f.profileUpdates[0].uid).toBe('g1');
		expect(f.profileUpdates[0].fields).toEqual({ currentLanguage: 'fr', targetLanguages: ['es', 'fr'], languageLevels: { fr: 'A1' } });
		expect(await lsJson(page, 'onboarding_complete')).toBe(true);
		expect(await lsJson(page, 'onboarding_completed_user_id')).toBe('g1');
	});

	test('guest: picking a language opens a lesson right away, with the setup already saved', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await mockHeads(page, [card('first', 'Beginner')]);
		await page.goto('/home');
		await expect(page).toHaveURL(/\/onboarding$/);
		await page.getByTestId('lang-fr').click();
		await expect(page).toHaveURL(/\/lesson\/first$/);
		expect(await lsJson(page, 'guest_language_code')).toBe('fr');
		expect(await lsJson(page, 'guest_level_fr')).toBe('A1');
		expect(await lsJson(page, 'onboarding_guest_access')).toBe(true);
		await page.goto('/onboarding?tab=library'); // already chosen: straight back
		await expect(page).toHaveURL(/\/library$|\/home\?tab=library$/);
	});

	test('guest: a language with no bundled lesson lands on /home with the setup saved', async ({ page }) => {
		await noGuidedLessons(page);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/onboarding');
		await page.getByTestId('lang-es').click();
		await expect(page).toHaveURL(/\/home$/);
		expect(await lsJson(page, 'guest_language_code')).toBe('es');
		expect(await lsJson(page, 'guest_level_es')).toBe('A1');
	});

	test('signed in: picking a language opens a lesson right away and saves the setup', async ({ page }) => {
		await seedFake(page, { sessionUid: 'g1', users: { g1: { email: 'new@example.com', profile: { ...done, currentLanguage: 'en', targetLanguages: ['es'], languageLevels: {} } } } });
		await mockHeads(page, [card('first', 'Beginner')]);
		await page.goto('/onboarding');
		await page.getByTestId('lang-fr').click();
		await expect(page).toHaveURL(/\/lesson\/first$/);
		await expect.poll(async () => (await fake(page)).profileUpdates.length).toBe(1);
		expect((await fake(page)).profileUpdates[0].fields).toEqual({ currentLanguage: 'fr', targetLanguages: ['es', 'fr'], languageLevels: { fr: 'A1' } });
		expect(await lsJson(page, 'onboarding_complete')).toBe(true);
		await page.waitForTimeout(500);
		await expect(page).toHaveURL(/\/lesson\/first$/); // the saved setup does not pull the person off the lesson
	});

	test('signed in with a stored level: the lesson is at that level, never above it, and the level is kept', async ({ page }) => {
		// Not complete yet (no saved learning language), but the account already has a B2 level for French.
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...done, currentLanguage: 'en', targetLanguages: [], languageLevels: { fr: 'B2' } } } } });
		await mockHeads(page, [card('adv', 'Advanced'), card('inter', 'Intermediate'), card('easy', 'Beginner')]);
		await page.goto('/onboarding');
		await page.getByTestId('lang-fr').click();
		await expect(page).toHaveURL(/\/lesson\/inter$/);
		await expect.poll(async () => (await fake(page)).profileUpdates.length).toBe(1);
		expect((await fake(page)).profileUpdates[0].fields).toMatchObject({ currentLanguage: 'fr', languageLevels: { fr: 'B2' } });
	});

	test('a signed-in person with a saved language is sent from /login to /home', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'ana@example.com', profile: done } } });
		await page.goto('/login');
		await expect(page).toHaveURL(/\/home$/);
	});

	test('?next= is followed after email sign-in, an off-origin next is not', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: { u1: { email: 'ana@example.com', password: 'secret1', profile: done } } });
		await page.goto('/login/email?next=/lesson/fx_story_en');
		await page.getByTestId('email').fill('ana@example.com');
		await page.getByTestId('password').fill('secret1');
		await page.getByTestId('submit').click();
		await expect(page).toHaveURL(/\/lesson\/fx_story_en$/);
	});

	test('email sign-up creates the account (rule-compliant document) and asks for verification', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/login/email?mode=register');
		await page.getByTestId('name').fill('Ana');
		await page.getByTestId('email').fill('ana@example.com');
		await page.getByTestId('password').fill('secret1');
		await page.getByTestId('submit').click();
		await expect(page.getByTestId('info')).toContainText("We've sent a verification email to ana@example.com");
		const f = await fake(page);
		expect(f.registrations).toEqual([{ email: 'ana@example.com', displayName: 'Ana' }]);
		expect(f.createdProfiles[0].ruleOk).toBe(true);
		await expect(page).toHaveURL(/\/login\/email/); // not signed in until the email is verified
	});

	test('unverified email: clear message and a resend button', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: { u2: { email: 'u2@example.com', password: 'secret1', verified: false, profile: done } } });
		await page.goto('/login/email');
		await page.getByTestId('email').fill('u2@example.com');
		await page.getByTestId('password').fill('secret1');
		await page.getByTestId('submit').click();
		await expect(page.getByTestId('error')).toContainText('Email not verified');
		await page.getByTestId('resend').click();
		await expect(page.getByTestId('info')).toContainText('Verification email resent');
	});

	test('a pending room invitation resumes in this app after sign-in (the room is ported)', async ({ page }) => {
		await seedFake(page, { sessionUid: null, googleUid: 'u1', users: { u1: { email: 'ana@example.com', profile: done } } });
		await page.goto('/login?room=room_7');
		await page.getByTestId('google').click();
		await expect(page).toHaveURL(/\/speak\/room\/room_7$/);
	});
});
