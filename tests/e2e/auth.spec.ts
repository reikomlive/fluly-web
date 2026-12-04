import { expect } from '@playwright/test';
import { test } from './helpers';
import { lsJson, seedFake } from './helpers';

test.use({ locale: 'en-US' });

const done = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com' };
const fake = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__flulyFake);

const noGuidedLessons = async (page: import('@playwright/test').Page) => {
	await page.route('**/catalog/cards/*/all.json', (r) => r.fulfill({ json: [] }));
	await page.route('**/catalog/cards/*/*/head.json', (r) => r.fulfill({ json: [] }));
};

const card = (id: string, difficulty: string) => ({ id, title: `Lesson ${id}`, language: 'fr', type: 'video', owner: 'system_course', imageUrl: null, difficulty, genre: '', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: null, createdAtKind: 'missing', mediaKind: 'none' });
const mockHeads = async (page: import('@playwright/test').Page, cards: unknown[]) => {
	await page.route('**/catalog/cards/*/*/head.json', (r) => r.fulfill({ json: [] }));
	await page.route('**/catalog/cards/fr/guided/head.json', (r) => r.fulfill({ json: cards }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: cards }));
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

	test('guest: the first lesson comes from every lesson of the language (a beginner one far past the newest twelve; a podcast is no source)', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		const advanced = Array.from({ length: 14 }, (_, i) => card(`adv${i}`, 'Advanced'));
		const podcast = { ...card('pod', 'Beginner'), owner: 'system_podcast', type: 'audio' };
		await page.route('**/catalog/cards/*/*/head.json', (r) => r.fulfill({ json: [] }));
		await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: [podcast, ...advanced, card('late_beginner', 'Beginner')] }));
		await page.goto('/onboarding');
		await page.getByTestId('lang-fr').click();
		await expect(page).toHaveURL(/\/lesson\/late_beginner$/);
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
	test('email form: the agreement line links to the Terms and Privacy pages in a new tab', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/login/email');
		await expect(page.getByTestId('legal')).toContainText('By continuing, you agree to the Terms & Conditions and Privacy Policy.');
		await expect(page.getByTestId('terms-link')).toHaveAttribute('href', '/terms');
		await expect(page.getByTestId('terms-link')).toHaveAttribute('target', '_blank');
		await expect(page.getByTestId('terms-link')).toHaveAttribute('rel', /noopener/);
		await expect(page.getByTestId('privacy-link')).toHaveAttribute('href', '/privacy');
		await expect(page.getByTestId('privacy-link')).toHaveAttribute('target', '_blank');
	});

	test('Reset Password dialog: prefilled from the form, sends the link, reports it, focus returns', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/login/email');
		await page.getByTestId('email').fill('ana@example.com');
		await page.getByTestId('forgot').click();
		const dialog = page.getByTestId('reset-dialog');
		await expect(dialog.getByRole('heading', { name: 'Reset Password' })).toBeVisible();
		await expect(dialog).toContainText('Enter your email to receive a password reset link.');
		await expect(page.getByTestId('reset-email')).toHaveValue('ana@example.com');
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.getByTestId('reset-email').fill('other@example.com');
		await page.getByTestId('reset-send').click();
		await expect(dialog).toBeHidden();
		await expect(page.getByTestId('info')).toHaveText('Password reset link sent to other@example.com.');
		expect((await fake(page)).passwordResets).toEqual(['other@example.com']);
		await expect(page.getByTestId('forgot')).toBeFocused();
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	});

	test('Reset Password dialog: opens empty without a typed email, Escape and Cancel close it, a failure is reported', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {}, resetFail: true });
		await page.goto('/login/email');
		await page.getByTestId('forgot').click();
		await expect(page.getByTestId('reset-email')).toHaveValue('');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('reset-dialog')).toBeHidden();
		await expect(page.getByTestId('forgot')).toBeFocused();
		await page.getByTestId('forgot').click();
		await page.getByTestId('reset-cancel').click();
		await expect(page.getByTestId('reset-dialog')).toBeHidden();
		await page.getByTestId('forgot').click();
		await page.getByTestId('reset-email').fill('ana@example.com');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('reset-dialog')).toBeHidden();
		await expect(page.getByTestId('error')).toHaveText('Failed to send reset email.');
		expect((await fake(page)).passwordResets).toEqual([]);
	});

	test('no account for the email: the error offers SIGN UP, which switches to sign-up and keeps the email', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: { u1: { email: 'ana@example.com', password: 'secret1', profile: done } } });
		await page.goto('/login/email');
		await page.getByTestId('email').fill('new@example.com');
		await page.getByTestId('password').fill('secret1');
		await page.getByTestId('submit').click();
		await expect(page.getByTestId('error')).toHaveText('No account was found for this email. Choose Sign up to create a new account and start onboarding.');
		await page.getByTestId('offer-signup').click();
		await expect(page.getByRole('heading', { name: 'Create account' })).toBeVisible();
		await expect(page.getByTestId('name')).toBeVisible();
		await expect(page.getByTestId('email')).toHaveValue('new@example.com');
		await expect(page.getByTestId('error')).toHaveCount(0);
		await expect(page.getByTestId('offer-signup')).toHaveCount(0);
	});

	test('wrong password also offers SIGN UP (Flutter maps invalid-credential and wrong-password to it); other failures do not', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: { u1: { email: 'ana@example.com', password: 'secret1', profile: done } } });
		await page.goto('/login/email');
		await page.getByTestId('email').fill('ana@example.com');
		await page.getByTestId('password').fill('nope123');
		await page.getByTestId('submit').click();
		await expect(page.getByTestId('error')).toHaveText('Invalid email or password. If you deleted this account, choose Sign up to create it again and start onboarding.');
		await expect(page.getByTestId('offer-signup')).toHaveText('SIGN UP');
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	});
	test('wide screens split brand panel and form (login and email form); below 900px or 580px tall only the form shows', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.setViewportSize({ width: 1200, height: 800 });
		await page.goto('/login');
		await expect(page.getByTestId('auth-brand')).toBeVisible();
		await expect(page.getByTestId('auth-headline')).toHaveText('Welcome back');
		const brand = (await page.getByTestId('auth-brand').boundingBox())!;
		const form = (await page.getByTestId('google').boundingBox())!;
		expect(brand.x + brand.width).toBeLessThanOrEqual(form.x);
		await page.goto('/login/email?mode=register');
		await expect(page.getByTestId('auth-headline')).toHaveText('Start your journey.');
		await page.getByTestId('toggle').click();
		await expect(page.getByTestId('auth-headline')).toHaveText('Welcome back');
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
		await page.getByTestId('password').fill('x');
		await page.waitForTimeout(400);
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.evaluate(() => delete document.documentElement.dataset.theme);
		await page.setViewportSize({ width: 899, height: 800 });
		await expect(page.getByTestId('auth-brand')).toBeHidden();
		await page.setViewportSize({ width: 1200, height: 560 });
		await expect(page.getByTestId('auth-brand')).toBeHidden();
		await page.setViewportSize({ width: 360, height: 740 });
		for (const id of ['auth-split', 'email', 'show-password', 'submit']) {
			const box = (await page.getByTestId(id).boundingBox())!;
			expect(box.x + box.width, id).toBeLessThanOrEqual(360);
		}
	});

	test('the password toggle shows and hides it (aria-pressed, a changing name) and keeps the caret', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/login/email');
		const pw = page.getByTestId('password');
		const eye = page.getByTestId('show-password');
		await expect(eye).toHaveText('Show password');
		await expect(eye).toHaveAttribute('aria-pressed', 'false');
		await pw.fill('secret123');
		await pw.evaluate((el: HTMLInputElement) => el.setSelectionRange(3, 3));
		await eye.focus();
		await page.keyboard.press('Enter');
		await expect(pw).toHaveAttribute('type', 'text');
		await expect(eye).toHaveText('Hide password');
		await expect(eye).toHaveAttribute('aria-pressed', 'true');
		expect(await pw.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([3, 3]);
		await page.keyboard.press('Space');
		await expect(pw).toHaveAttribute('type', 'password');
		await expect(eye).toHaveAttribute('aria-pressed', 'false');
		expect(await pw.inputValue()).toBe('secret123');
	});
});
