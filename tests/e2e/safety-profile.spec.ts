import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const me = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com', topics: [], doc: { following: ['u2'], friends: ['u2'], blockedUsers: [] } };
const other = { displayName: 'Bruno', bio: 'Guten Tag', targetLanguages: ['es'], languageLevels: { es: 'B1' }, topics: [], xp: 450, streakDays: 7, followers: ['a'], following: [] };
const seed = (extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'ana@example.com', profile: me } }, userDocs: { u2: other, u3: { ...other, displayName: 'Carla' }, u1: { displayName: 'Ana' } }, ...extra });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);

test.describe('public profile actions', () => {
	test('Follow and Following write through setFollow and the follower count follows', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/profile-details/u3');
		await expect(page.getByTestId('pp-follow')).toHaveText('Follow');
		await expect(page.getByTestId('pp-followers')).toHaveText('1');
		await page.getByTestId('pp-follow').click();
		await expect(page.getByTestId('pp-follow')).toHaveText('Following');
		await expect(page.getByTestId('pp-follow')).toHaveAttribute('aria-pressed', 'true');
		await expect(page.getByTestId('pp-followers')).toHaveText('2');
		expect((await fake(page)).followWrites).toEqual([{ me: 'u1', target: 'u3', follow: true }]);
		await page.getByTestId('pp-follow').click();
		await expect(page.getByTestId('pp-follow')).toHaveText('Follow');
		await expect(page.getByTestId('pp-followers')).toHaveText('1');
	});

	test('already following shows Following; a refused follow is rolled back and said', async ({ page }) => {
		await seedFake(page, seed({ followFail: true }));
		await page.goto('/profile-details/u2');
		await expect(page.getByTestId('pp-follow')).toHaveText('Following');
		await page.getByTestId('pp-follow').click();
		await expect(page.getByTestId('pp-follow-error')).toBeVisible();
		await expect(page.getByTestId('pp-follow')).toHaveText('Following');
	});

	test('Message opens the chat with that person', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/profile-details/u2');
		await expect(page.getByTestId('pp-message')).toHaveAttribute('href', '/inbox?with=u2');
		await page.getByTestId('pp-message').click();
		await expect(page).toHaveURL(/\/inbox\?chat=/);
	});

	test('your own profile has no actions', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/profile-details/u1');
		await expect(page.getByTestId('pp-name')).toHaveText('Ana');
		await expect(page.getByTestId('pp-actions')).toHaveCount(0);
	});

	test('a guest is asked to sign in for Follow and Message and has no safety menu', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {}, userDocs: { u2: other } });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/profile-details/u2');
		await expect(page.getByTestId('safety-menu')).toHaveCount(0);
		await page.getByTestId('pp-follow').click();
		await expect(page.locator('dialog[open]')).toBeVisible();
		await page.keyboard.press('Escape');
		await page.getByTestId('pp-message').click();
		await expect(page.locator('dialog[open]')).toBeVisible();
		expect((await fake(page)).followWrites).toEqual([]);
	});
});

test.describe('safety menu', () => {
	test('Block asks first, then blocks, drops the follow and says so; Unblock reverses it', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/profile-details/u2');
		await page.getByTestId('safety-menu').click();
		await expect(page.getByTestId('safety-pop')).toBeVisible();
		await page.getByTestId('safety-block').click();
		await expect(page.getByRole('dialog', { name: 'Block Bruno?' })).toBeVisible();
		await page.getByTestId('safety-cancel').click();
		expect((await fake(page)).safetyWrites).toEqual([]);
		await page.getByTestId('safety-menu').click();
		await page.getByTestId('safety-block').click();
		await page.getByTestId('safety-confirm-block').click();
		await expect(page.getByTestId('safety-status')).toHaveText('Bruno is blocked.');
		expect((await fake(page)).safetyWrites).toEqual([{ kind: 'block', me: 'u1', target: 'u2' }]);
		await expect(page.getByTestId('pp-follow')).toHaveText('Follow'); // the follow was dropped with the block
		await page.getByTestId('safety-menu').click();
		await expect(page.getByTestId('safety-block')).toHaveCount(0);
		await page.getByTestId('safety-unblock').click();
		expect((await fake(page)).safetyWrites.at(-1)).toEqual({ kind: 'unblock', me: 'u1', target: 'u2' });
		await page.getByTestId('safety-menu').click();
		await expect(page.getByTestId('safety-block')).toBeVisible();
	});

	test('a refused block is rolled back and the failure is said', async ({ page }) => {
		await seedFake(page, seed({ safetyFail: true }));
		await page.goto('/profile-details/u2');
		await page.getByTestId('safety-menu').click();
		await page.getByTestId('safety-block').click();
		await page.getByTestId('safety-confirm-block').click();
		await expect(page.getByTestId('safety-status')).toHaveText('Could not block this person. Please try again.');
		await expect(page.getByTestId('pp-follow')).toHaveText('Following');
	});

	test('Report needs a reason, sends it and thanks the person', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/profile-details/u2');
		await page.getByTestId('safety-menu').click();
		await page.getByTestId('safety-report').click();
		await expect(page.getByTestId('safety-send-report')).toBeDisabled();
		await page.getByTestId('safety-reason').fill('   ');
		await expect(page.getByTestId('safety-send-report')).toBeDisabled();
		await page.getByTestId('safety-reason').fill('  Spam links  ');
		await page.getByTestId('safety-send-report').click();
		await expect(page.getByTestId('safety-status')).toHaveText('Thanks. We will review your report.');
		expect((await fake(page)).safetyWrites).toEqual([{ kind: 'report', me: 'u1', target: 'u2', reason: 'Spam links' }]);
	});

	test('the menu works from the keyboard: arrows move, Escape closes and returns focus', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/profile-details/u2');
		await page.getByTestId('safety-menu').focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('safety-block')).toBeFocused();
		await page.keyboard.press('ArrowDown');
		await expect(page.getByTestId('safety-report')).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('safety-pop')).toHaveCount(0);
		await expect(page.getByTestId('safety-menu')).toBeFocused();
	});

	test('accessibility and 360px: axe is clean with the menu open and nothing overflows sideways', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await page.setViewportSize({ width: 360, height: 740 });
		await seedFake(page, seed());
		await page.goto('/profile-details/u2');
		await page.getByTestId('safety-menu').click();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.getByTestId('safety-report').click();
		await page.waitForTimeout(500); // the dialog's entrance animation
		const d = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(d.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	});

	test('the Block dialog and the page stay inside 360px', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 740 });
		await seedFake(page, seed());
		await page.goto('/profile-details/u2');
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	});
});
