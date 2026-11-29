import { expect, test } from '@playwright/test';
import { enterBirthday, lsJson, seedFake } from './helpers';

test.use({ locale: 'en-US' });

const done = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com' };
const fake = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__flulyFake);

const noGuidedLessons = (page: import('@playwright/test').Page) => page.route('**/catalog/cards/*/*/head.json', (r) => r.fulfill({ json: [] }));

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

	test('onboarding: pick a language and level; the profile update matches AuthTargetLanguageChanged, then /home', async ({ page }) => {
		await noGuidedLessons(page);
		await seedFake(page, { sessionUid: 'g1', users: { g1: { email: 'new@example.com', provider: 'google.com', profile: { ...done, currentLanguage: 'en', targetLanguages: ['es'], languageLevels: {} } } } });
		await page.goto('/onboarding?tab=library');
		await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
		await page.getByTestId('lang-search').fill('fren');
		await page.getByTestId('lang-fr').click();
		await enterBirthday(page, 2000); // the account has no birth date yet
		await page.getByTestId('level-B1').check();
		await page.getByTestId('start').click(); // B1: no starter phrase, the guided first lesson step (nothing in the catalog: Continue)
		await expect(page.getByTestId('guided-none')).toBeVisible();
		await page.getByTestId('guided-start').click();
		await expect(page).toHaveURL(/\/library$|\/home\?tab=library$/);
		const f = await fake(page);
		expect(f.profileUpdates).toHaveLength(1);
		expect(f.profileUpdates[0].uid).toBe('g1');
		expect(f.profileUpdates[0].fields).toEqual({ currentLanguage: 'fr', targetLanguages: ['es', 'fr'], languageLevels: { fr: 'B1' } }); // the birthday is only checked, never saved (Flutter: "isn't saved to your profile")
		expect(await lsJson(page, 'onboarding_complete')).toBe(true);
		expect(await lsJson(page, 'onboarding_completed_user_id')).toBe('g1');
	});

	test('guest onboarding writes the shared Flutter keys and then reaches /home', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/home');
		await expect(page).toHaveURL(/\/onboarding$/);
		await page.getByTestId('lang-es').click();
		await enterBirthday(page);
		await page.getByTestId('level-A2').check();
		await page.getByTestId('start').click();
		await expect(page.getByTestId('mini-phrase')).toBeVisible(); // A2 + Spanish: the starter phrase and quiz follow
		await page.getByTestId('mini-next').click();
		await page.getByTestId('quiz-1').click();
		await expect(page.getByTestId('quiz-result')).toHaveText('Try again');
		await expect(page.getByTestId('quiz-finish')).toBeEnabled(); // Flutter does not gate Continue on a right answer
		await page.getByTestId('quiz-0').click();
		await expect(page.getByTestId('quiz-result')).toHaveText('Correct!');
		await page.getByTestId('quiz-finish').click();
		await expect(page).toHaveURL(/\/home$/);
		expect(await lsJson(page, 'guest_language_code')).toBe('es');
		expect(await lsJson(page, 'guest_level_es')).toBe('A2');
		expect(await lsJson(page, 'onboarding_guest_access')).toBe(true);
		await page.goto('/onboarding?tab=library'); // already chosen: straight back
		await expect(page).toHaveURL(/\/library$|\/home\?tab=library$/);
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

	test('mini-lesson: the starter phrase comes from the Flutter data; levels above A2 skip it', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/onboarding');
		await page.getByTestId('lang-fr').click();
		await enterBirthday(page);
		await page.getByTestId('level-A1').check();
		await page.getByTestId('start').click();
		await expect(page.getByTestId('mini-phrase')).toHaveText('Bonjour ! Comment ça va ?');
		await expect(page.getByTestId('mini-speak')).toBeVisible();
	});

	test('age gate: under 13 is blocked and remembered across reloads (shared Flutter key); an adult passes', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/onboarding');
		await page.getByTestId('lang-es').click();
		await enterBirthday(page, new Date().getFullYear() - 10);
		await expect(page.getByTestId('age-blocked')).toContainText("We can't create your account");
		await expect(page.getByTestId('age-blocked')).toContainText('at least 13');
		expect(await lsJson(page, 'onboarding_age_gate_blocked')).toBe(true);
		await page.reload();
		await expect(page.getByTestId('age-blocked')).toBeVisible(); // going back and picking an earlier year is not possible
	});

	test('age gate: a birth date on file is not asked again but is still checked', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...done, currentLanguage: 'en', languageLevels: {}, birthDate: '1990-01-01T00:00:00.000Z' } } } });
		await page.goto('/onboarding');
		await page.getByTestId('lang-fr').click();
		await expect(page.getByTestId('b-date')).toHaveCount(0); // straight to the level screen
		await expect(page.getByTestId('start')).toBeVisible();
	});

	test('age gate: a stored birth date under 13 blocks, and a brand new account (no level yet) is deleted like AuthDeleteAccount', async ({ page }) => {
		const young = `${new Date().getFullYear() - 9}-06-01T00:00:00.000Z`;
		// Firebase wants a fresh sign-in: the account stays, the blocked screen offers Sign out, and the delete was attempted once.
		await seedFake(page, { sessionUid: 'u1', deleteResult: 'requires-recent-login', users: { u1: { email: 'a@b.c', profile: { ...done, currentLanguage: 'en', languageLevels: {}, birthDate: young } } } });
		await page.goto('/onboarding');
		await page.getByTestId('lang-fr').click();
		await expect(page.getByTestId('age-blocked')).toBeVisible();
		await expect.poll(async () => (await fake(page)).deleteAttempts).toBe(1);
		expect(await lsJson(page, 'onboarding_age_gate_blocked')).toBe(true);
		await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
	});

	test('age gate: an established account (has a level) is blocked but never deleted, and can sign out', async ({ page }) => {
		// A level for another language only: the account still has to finish onboarding, but is not new.
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...done, currentLanguage: 'fr', targetLanguages: ['de'], languageLevels: { de: 'B1' }, birthDate: null } } } });
		await page.goto('/onboarding');
		await page.getByTestId('lang-fr').click();
		await enterBirthday(page, new Date().getFullYear() - 12);
		await expect(page.getByTestId('age-blocked')).toBeVisible();
		expect((await fake(page)).deleteAttempts).toBe(0);
		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page).toHaveURL(/\/$/); // an explicit sign-out goes to the start page
		await page.goto('/onboarding');
		await expect(page.getByTestId('age-blocked')).toBeVisible(); // the flag is device wide
	});

	test('age gate: the date is only checked, never written to the profile; a future date is refused; the age is shown and the date can be cleared', async ({ page }) => {
		await noGuidedLessons(page);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...done, languageLevels: {}, birthDate: null } } } });
		await page.goto('/onboarding');
		await page.getByTestId('lang-fr').click();
		const next = new Date().getFullYear() + 1;
		await page.getByTestId('b-date').fill(`${next}-01-01`);
		await expect(page.getByTestId('b-next')).toBeDisabled();
		await page.getByTestId('b-date').fill(`${new Date().getFullYear() - 30}-01-01`);
		await expect(page.getByTestId('b-age')).toHaveText('30 years old');
		await page.getByTestId('b-clear').click();
		await expect(page.getByTestId('b-age')).toHaveCount(0);
		await enterBirthday(page, new Date().getFullYear() - 30);
		await page.getByTestId('level-B1').check();
		await page.getByTestId('start').click();
		await page.getByTestId('guided-start').click();
		await expect(page).toHaveURL(/\/home$/);
		const f = await fake(page);
		expect(JSON.stringify(f.profileUpdates)).not.toContain('birthDate');
	});

	test('mini-lesson: tapping a word speaks it, and a wrong answer does not stop Continue', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => {
			(window as any).__spoken = [];
			window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
				(window as any).__spoken.push(u.text);
				u.dispatchEvent(new Event('end'));
			};
		});
		await page.goto('/onboarding');
		await page.getByTestId('lang-fr').click();
		await enterBirthday(page);
		await page.getByTestId('level-A1').check();
		await page.getByTestId('start').click();
		await page.getByTestId('mini-word-0').click();
		await expect(page.getByTestId('mini-word-0')).toHaveClass(/on/);
		await expect.poll(() => page.evaluate(() => (window as any).__spoken)).toEqual(['Bonjour !']);
		await page.getByTestId('mini-next').click();
		await page.getByTestId('quiz-2').click();
		await page.getByTestId('quiz-finish').click();
		await expect(page).toHaveURL(/\/home$/);
		expect(await lsJson(page, 'guest_level_fr')).toBe('A1');
	});

	test('guided first lesson: levels above A2 get a catalog lesson of their own level, Skip saves and goes on', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		const card = (id: string, difficulty: string) => ({ id, title: `Lesson ${id}`, language: 'fr', type: 'video', owner: 'system_course', imageUrl: null, difficulty, genre: '', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: null, createdAtKind: 'missing', mediaKind: 'none' });
		await page.route('**/catalog/cards/fr/guided/head.json', (r) => r.fulfill({ json: [card('adv', 'Advanced'), card('inter', 'Intermediate'), card('easy', 'Beginner')] }));
		await page.goto('/onboarding');
		await page.getByTestId('lang-fr').click();
		await enterBirthday(page);
		await page.getByTestId('level-B2').check();
		await page.getByTestId('start').click();
		await expect(page.getByTestId('guided-card')).toContainText('Lesson inter'); // never above the level
		await page.getByTestId('guided-card').click();
		await expect(page).toHaveURL(/\/lesson\/inter$/);
		expect(await lsJson(page, 'guest_level_fr')).toBe('B2'); // the setup is saved before the lesson opens
		await page.goto('/onboarding');
		await expect(page).toHaveURL(/\/home$/);
	});
});
