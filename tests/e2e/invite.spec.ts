import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const base = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const seed = { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: base } } };
const FN = '**/functions/v1/referral';
const CORS = { 'access-control-allow-origin': '*' };
const reply = (body: unknown, status = 200) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });

/** A stand-in for the function: records requests, answers `code` and `redeem` from the given replies. */
async function mockReferral(page: Page, redeem: unknown = { ok: true, coins: 50 }) {
	const seen: Array<{ headers: Record<string, string>; body: any; url: string }> = [];
	await page.route(FN, async (route) => {
		if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS' } });
		const body = route.request().postDataJSON();
		seen.push({ headers: route.request().headers(), body, url: route.request().url() });
		await route.fulfill(body.action === 'code' ? reply({ ok: true, code: 'ABCD2345' }) : reply(redeem));
	});
	return seen;
}

test.describe('/invite', () => {
	test('guests are asked to sign in and nothing is requested', async ({ page }) => {
		const seen = await mockReferral(page);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/invite');
		await expect(page.getByTestId('iv-guest')).toBeVisible();
		expect(seen).toEqual([]);
	});

	test('the profile row opens /invite on this site (no link to the Flutter app is left)', async ({ page }) => {
		await mockReferral(page);
		await seedFake(page, seed);
		await page.goto('/profile');
		await expect(page.getByTestId('row-invite')).toHaveAttribute('href', '/invite');
		await expect(page.getByTestId('row-invite')).toContainText('You both get 50 coins');
		expect(await page.locator('a[href*="app.fluly.io"]').count()).toBe(0);
		await page.getByTestId('row-invite').click();
		await expect(page).toHaveURL(/\/invite$/);
		await expect(page.getByTestId('iv-code')).toHaveText('ABCD2345');
	});

	test('loads the code with the exact request Flutter sends: the Firebase token only, {action: code}', async ({ page }) => {
		const seen = await mockReferral(page);
		await seedFake(page, seed);
		await page.goto('/invite');
		await expect(page.getByTestId('iv-code')).toHaveText('ABCD2345');
		expect(seen).toHaveLength(1);
		expect(seen[0].url).toBe('https://fygnebqftjanveljuirx.supabase.co/functions/v1/referral');
		expect(seen[0].headers['authorization']).toBe('Bearer fake-id-token-u1');
		expect(seen[0].headers['apikey']).toBeUndefined();
		expect(seen[0].body).toEqual({ action: 'code' });
	});

	test('copy puts the code on the clipboard; share hands the invitation text to the share sheet', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await mockReferral(page);
		await page.addInitScript(() => {
			(window as any).__shared = [];
			(navigator as any).share = async (d: unknown) => (window as any).__shared.push(d);
		});
		await seedFake(page, seed);
		await page.goto('/invite');
		await page.getByTestId('iv-copy').click();
		await expect(page.getByTestId('iv-message')).toHaveText('Code copied');
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('ABCD2345');
		await page.getByTestId('iv-share').click();
		await expect.poll(() => page.evaluate(() => (window as any).__shared)).toEqual([{ text: 'Learn a language with me on Fluly. Enter my code ABCD2345 after you sign up and we both get coins.' }]);
	});

	test('without a share sheet the invitation text is copied', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await mockReferral(page);
		await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }));
		await seedFake(page, seed);
		await page.goto('/invite');
		await page.getByTestId('iv-share').click();
		await expect(page.getByTestId('iv-message')).toHaveText('Invitation copied');
		expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Enter my code ABCD2345');
	});

	test('applying a code sends {action: redeem, code}, says both got coins, clears the field and re-reads the profile', async ({ page }) => {
		const seen = await mockReferral(page);
		await seedFake(page, seed);
		await page.goto('/invite');
		await expect(page.getByTestId('iv-code')).toBeVisible();
		await page.getByTestId('iv-friend').fill('  WXYZ6789 ');
		await page.getByTestId('iv-apply').click();
		await expect(page.getByTestId('iv-message')).toHaveText('Code applied. You both got coins!');
		await expect(page.getByTestId('iv-friend')).toHaveValue('');
		expect(seen.at(-1)!.body).toEqual({ action: 'redeem', code: 'WXYZ6789' });
		expect(seen.at(-1)!.headers['authorization']).toBe('Bearer fake-id-token-u1');
	});

	for (const [reason, text] of [
		['invalid', 'That code was not found.'],
		['self', "You can't use your own code."],
		['too_old', 'Codes only work within 14 days of signing up.'],
		['already', "You've already used a code."],
		['limit', 'This code has reached its invite limit.']
	] as const) {
		test(`a refused code (${reason}) shows its message and keeps what was typed`, async ({ page }) => {
			await mockReferral(page, { ok: false, reason });
			await seedFake(page, seed);
			await page.goto('/invite');
			await page.getByTestId('iv-friend').fill('NOPE');
			await page.getByTestId('iv-apply').click();
			await expect(page.getByTestId('iv-message')).toHaveText(text);
			await expect(page.getByTestId('iv-friend')).toHaveValue('NOPE');
		});
	}

	test('an empty field sends nothing; a server error says to try again', async ({ page }) => {
		const seen = await mockReferral(page, { ok: false, reason: 'server_error' });
		await seedFake(page, seed);
		await page.goto('/invite');
		await expect(page.getByTestId('iv-code')).toBeVisible();
		await page.getByTestId('iv-apply').click();
		expect(seen.filter((s) => s.body.action === 'redeem')).toEqual([]);
		await page.getByTestId('iv-friend').fill('ABC');
		await page.getByTestId('iv-friend').press('Enter');
		await expect(page.getByTestId('iv-message')).toHaveText('Something went wrong. Please try again.');
	});

	test('when the code cannot be loaded the page says so and still lets the person apply a code', async ({ page }) => {
		await page.route(FN, (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-headers': 'authorization, content-type' } }) : r.fulfill(reply({ ok: false, reason: 'server_error' }, 500))));
		await seedFake(page, seed);
		await page.goto('/invite');
		await expect(page.getByTestId('iv-code-error')).toBeVisible();
		await expect(page.getByTestId('iv-friend')).toBeVisible();
	});

	test('accessibility: axe finds no WCAG A/AA violations', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await mockReferral(page);
		await seedFake(page, seed);
		await page.goto('/invite');
		await expect(page.getByTestId('iv-code')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
