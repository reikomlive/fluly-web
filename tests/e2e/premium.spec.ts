import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const base = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const seed = (profile: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...base, ...profile } } } });
const FN = '**/functions/v1/premium';

test.describe('/premium', () => {
	test('guests are asked to sign in', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/premium');
		await expect(page.getByTestId('pm-guest')).toBeVisible();
	});

	test('plans like the app: picking one points the checkout at its Gumroad product; ?plan= preselects; Support offers email and WhatsApp', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/premium');
		await expect(page.getByTestId('pm-buy')).toHaveAttribute('href', 'https://reikom.gumroad.com/l/linguaflow-monthly');
		await expect(page.getByTestId('pm-plan-6_months')).toContainText('$3.33/mo');
		await page.getByTestId('pm-plan-1_year').click();
		await expect(page.getByTestId('pm-buy')).toHaveAttribute('href', 'https://reikom.gumroad.com/l/linguaflow-yearly');
		await expect(page.getByTestId('pm-buy')).toHaveAttribute('target', '_blank');
		await page.goto('/premium?plan=6_months');
		await expect(page.getByTestId('pm-buy')).toHaveAttribute('href', 'https://reikom.gumroad.com/l/linguaflow-6months');
		await page.getByTestId('pm-support').click();
		await expect(page.getByTestId('pm-support-sheet').getByRole('link', { name: /WhatsApp/ })).toHaveAttribute('href', /^https:\/\/wa\.me\//);
		await expect(page.getByTestId('pm-support-sheet').getByRole('link', { name: /Email/ })).toHaveAttribute('href', /^mailto:/);
	});

	test('free and Premium status come from the user document (type and expiry)', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/premium');
		await expect(page.getByTestId('pm-status')).toHaveAttribute('data-premium', 'false');
		await expect(page.getByText('You are on the free plan')).toBeVisible();
		await seedFake(page, seed({ isPremium: true, doc: { premiumType: 'gumroad', subscriptionExpiry: { seconds: 4_102_444_800, nanoseconds: 0 } } }));
		await page.goto('/premium');
		await expect(page.getByTestId('pm-status')).toHaveAttribute('data-premium', 'true');
		await expect(page.getByTestId('pm-type')).toHaveText('gumroad');
		await expect(page.getByTestId('pm-expires')).toContainText('2100');
	});

	test('redeem: POSTs {action: redeem, code} to the premium function with the Firebase ID token, then reads the updated status', async ({ page }) => {
		let seen: { headers: Record<string, string>; body: unknown; url: string } | null = null;
		await seedFake(page, seed());
		await page.route(FN, async (route) => {
			seen = { headers: route.request().headers(), body: route.request().postDataJSON(), url: route.request().url() };
			// the server grants Premium and writes users/{uid}; the page then re-reads the profile
			await page.evaluate(() => (window as any).__flulyFake.setProfile('u1', { isPremium: true, doc: { premiumType: 'promo' } }));
			await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, premium: { isPremium: true, type: 'promo', expiresAt: null } }) });
		});
		await page.goto('/premium');
		await page.getByTestId('pm-code').fill('  FLULY-PROMO ');
		await page.getByTestId('pm-redeem').click();
		await expect(page.getByTestId('pm-message')).toHaveText('Premium is active. Thank you!');
		await expect(page.getByTestId('pm-status')).toHaveAttribute('data-premium', 'true');
		expect(seen!.url).toBe('https://fygnebqftjanveljuirx.supabase.co/functions/v1/premium');
		expect(seen!.headers['authorization']).toBe('Bearer fake-id-token-u1');
		expect(seen!.headers['content-type']).toContain('application/json');
		expect(seen!.body).toEqual({ action: 'redeem', code: 'FLULY-PROMO' });
	});

	test('a refused code shows the server\'s message and changes nothing', async ({ page }) => {
		await seedFake(page, seed());
		await page.route(FN, (r) => r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: false, code: 'invalid_code', message: 'That code is not valid.' }) }));
		await page.goto('/premium');
		await page.getByTestId('pm-code').fill('NOPE');
		await page.getByTestId('pm-redeem').click();
		await expect(page.getByTestId('pm-message')).toHaveText('That code is not valid.');
		await expect(page.getByTestId('pm-status')).toHaveAttribute('data-premium', 'false');
	});

	test('refresh sends {action: refresh}; a network failure is reported without crashing', async ({ page }) => {
		const bodies: unknown[] = [];
		await seedFake(page, seed());
		await page.route(FN, (r) => {
			bodies.push(r.request().postDataJSON());
			return bodies.length === 1
				? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' })
				: r.abort('connectionrefused');
		});
		await page.goto('/premium');
		await page.getByTestId('pm-refresh').click();
		await expect(page.getByTestId('pm-message')).toHaveText('Your Premium status is up to date.');
		await page.getByTestId('pm-refresh').click();
		await expect(page.getByTestId('pm-message')).toHaveText('Check your connection and try again.');
		expect(bodies).toEqual([{ action: 'refresh' }, { action: 'refresh' }]);
	});

	test('the page never writes Premium fields to Firestore', async ({ page }) => {
		await seedFake(page, seed());
		await page.route(FN, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' }));
		await page.goto('/premium');
		await page.getByTestId('pm-refresh').click();
		await expect(page.getByTestId('pm-message')).toBeVisible();
		const f = await page.evaluate(() => (window as any).__flulyFake);
		expect(f.profileUpdates).toEqual([]);
		expect(f.vocabSets).toEqual([]);
	});

	test('accessibility: axe finds no WCAG A/AA violations on /premium', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed());
		await page.goto('/premium');
		await expect(page.getByTestId('pm-status')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
void ({} as Page);
