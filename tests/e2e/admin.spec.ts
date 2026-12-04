import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const ts = (ago: number) => ({ seconds: Math.floor(Date.now() / 1000) - ago, nanoseconds: 0 });
const profile = (email: string) => ({ isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email });
const base = (email: string | null, extra: Record<string, unknown> = {}) => ({
	sessionUid: email ? 'u1' : null,
	users: email ? { u1: { email, profile: profile(email) } } : {},
	// the emails are in the private profiles, not in the public documents
	allUsers: { target1: { displayName: 'Tara', isPremium: true }, other: { displayName: 'Omar' } },
	privateProfiles: { target1: { email: 'tara@example.com' }, other: { email: 'omar@example.com' } },
	reports: [{ id: 'r1', data: { targetId: 'target1', reporterId: 'rep1', reason: 'Spam', type: 'user', status: 'pending', timestamp: ts(10) } }, { id: 'r2', data: { targetId: 'p1', reporterId: 'rep2', reason: 'Rude', type: 'forum_post', status: 'pending', timestamp: ts(20) } }],
	bugs: [{ id: 'b1', data: { title: 'Crash', description: 'It crashed', severity: 'high', status: 'open', userEmail: 'x@y.z', userId: 'x', createdAt: ts(5) } }, { id: 'b2', data: { title: 'Old', status: 'resolved', createdAt: ts(500) } }],
	promoClaims: { target1: ['CODE1'] },
	...extra
});

test.describe('/admin', () => {
	test('a person who is not the admin is sent away and sees nothing admin related', async ({ page }) => {
		await seedFake(page, base('ana@example.com'));
		await page.goto('/admin');
		await expect(page).not.toHaveURL(/\/admin/);
		await expect(page.getByText('Admin', { exact: true })).toHaveCount(0);
		await expect(page.locator('[data-testid^="ad-"]')).toHaveCount(0);
		expect((await fake(page)).adminLog).toEqual([]);
	});
	test('guests are sent away too', async ({ page }) => {
		await seedFake(page, base(null));
		await page.goto('/admin');
		await expect(page).not.toHaveURL(/\/admin/);
		await expect(page.locator('[data-testid^="ad-"]')).toHaveCount(0);
	});
	test('the admin reviews reports: dismiss, or ban a user (collection users, in one batch)', async ({ page }) => {
		await seedFake(page, base('reikomuk@gmail.com'));
		await page.goto('/admin');
		await expect(page.getByTestId('ad-report')).toHaveCount(1);
		await page.getByTestId('ad-ban').click();
		await expect(page.getByTestId('ad-no-reports')).toBeVisible();
		expect((await fake(page)).adminLog.find((x: any) => x.op === 'adminResolveReport').args).toEqual({ reportId: 'r1', target: { collection: 'users', id: 'target1' } });
		await page.getByTestId('ad-type').selectOption('forum_post');
		await expect(page.getByTestId('ad-report')).toHaveCount(1);
		await expect(page.getByTestId('ad-ban')).toHaveCount(0); // content cannot be banned from here
		await page.getByTestId('ad-dismiss').click();
		expect((await fake(page)).adminLog.filter((x: any) => x.op === 'adminResolveReport').at(-1).args).toEqual({ reportId: 'r2' });
	});
	test('bugs: open list, resolve; user search and claimed codes', async ({ page }) => {
		await seedFake(page, base('reikomuk@gmail.com'));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-bugs').click();
		await expect(page.getByTestId('ad-bug')).toHaveCount(1);
		await page.getByTestId('ad-resolve').click();
		await expect(page.getByTestId('ad-no-bugs')).toBeVisible();
		expect((await fake(page)).adminLog.find((x: any) => x.op === 'adminSetBugStatus').args).toEqual({ id: 'b1', status: 'resolved' });
		await page.getByTestId('ad-tab-users').click();
		await page.getByTestId('ad-search').fill('tara@');
		await page.getByTestId('ad-search').press('Enter');
		await expect(page.getByTestId('ad-user')).toContainText('Tara');
		await expect(page.getByTestId('ad-user')).toContainText('tara@example.com');
		await expect(page.getByTestId('ad-user')).toContainText('Premium');
		await page.getByTestId('ad-codes').click();
		await expect(page.getByTestId('ad-codes-list')).toHaveText('CODE1');
	});
	test('codes: generate (the Flutter document shape), filter, delete', async ({ page }) => {
		await seedFake(page, base('reikomuk@gmail.com', { promoCodes: [{ id: 'PRO-AAAA', data: { isClaimed: false, source: 'manual_admin', amount_paid: 500, currency: 'USD' } }, { id: 'GUM-1', data: { isClaimed: true, claimedBy: 'u9', source: 'gumroad' } }] }));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-codes').click();
		await expect(page.getByTestId('ad-code')).toHaveCount(2);
		await page.getByTestId('ad-gen-custom').fill('VIP-2026');
		await page.getByTestId('ad-gen-submit').click();
		await expect(page.getByTestId('ad-generated')).toContainText('VIP-2026');
		const w = (await fake(page)).adminLog.find((x: any) => x.op === 'adminCreatePromoCodes').args;
		expect(w[0]).toMatchObject({ id: 'VIP-2026', data: { isClaimed: false, createdBy: 'admin', source: 'manual_admin', claimedBy: null, amount_paid: 0, currency: 'USD' } });
		await page.getByTestId('ad-code-filter').fill('gum');
		await expect(page.getByTestId('ad-code')).toHaveCount(1);
		await page.getByTestId('ad-code-delete').click();
		expect((await fake(page)).adminLog.find((x: any) => x.op === 'adminDeletePromoCode').args).toEqual({ id: 'GUM-1' });
	});
	test('premium toggle calls the Supabase premium function as Flutter does (Bearer ID token, action admin_set) and shows a refusal', async ({ page }) => {
		await seedFake(page, base('reikomuk@gmail.com'));
		const seen: Array<{ auth: string | undefined; body: any }> = [];
		let refuse = false;
		await page.route('**/functions/v1/premium', async (route) => {
			seen.push({ auth: route.request().headers()['authorization'], body: route.request().postDataJSON() });
			await route.fulfill(refuse ? { status: 403, json: { ok: false, message: 'Not an admin.' } } : { json: { ok: true } });
		});
		await page.goto('/admin');
		await page.getByTestId('ad-tab-users').click();
		await page.getByTestId('ad-search').fill('tara@');
		await page.getByTestId('ad-search').press('Enter');
		await expect(page.getByTestId('ad-premium')).toHaveText('Remove Premium'); // Tara is Premium
		await page.getByTestId('ad-premium').click();
		await expect(page.getByTestId('ad-premium')).toHaveText('Grant Premium');
		expect(seen[0].auth).toMatch(/^Bearer fake-id-token/);
		expect(seen[0].body).toEqual({ action: 'admin_set', userId: 'target1', grant: false });
		refuse = true;
		await page.getByTestId('ad-premium').click();
		await expect(page.getByTestId('ad-note')).toHaveText('Not an admin.');
		await expect(page.getByTestId('ad-premium')).toHaveText('Grant Premium');
	});
	test('axe', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base('reikomuk@gmail.com'));
		await page.goto('/admin');
		await expect(page.getByTestId('ad-report')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('/admin Leaderboard tab', () => {
	const top = { allUsers: { a: { displayName: 'Ada', xp: 900, isPremium: true, streakDays: 7, totalListeningMinutes: 90, lessonsCompleted: 12, currentLanguage: 'fr', languageLevels: { fr: 'B1' } }, b: { displayName: 'Bo', xp: 500 }, c: { displayName: 'Cy', xp: 120, email: 'cy@legacy.example' }, d: { xp: 10 } }, privateProfiles: { a: { email: 'ada@private.example' } } };

	test('top users by XP with rank, Premium mark and the expanded figures and contact', async ({ page }) => {
		await seedFake(page, base('reikomuk@gmail.com', top));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-leaderboard').click();
		const rows = page.getByTestId('ad-lb-row');
		await expect(rows).toHaveCount(4);
		await expect(rows.nth(0)).toContainText('#1');
		await expect(rows.nth(0)).toContainText('Ada');
		await expect(rows.nth(0).getByTestId('ad-lb-xp')).toHaveText('900 XP');
		await expect(rows.nth(3)).toContainText('Unknown');
		await rows.nth(0).locator('summary').click();
		await expect(rows.nth(0)).toContainText('7 Days streak');
		await expect(rows.nth(0)).toContainText('90m Listened');
		await expect(rows.nth(0)).toContainText('Learning: fr (B1)');
		await expect(rows.nth(0)).toContainText('Contact: ada@private.example');
		await rows.nth(2).locator('summary').click();
		await expect(rows.nth(2)).toContainText('Contact: cy@legacy.example');
		await rows.nth(1).locator('summary').click();
		await expect(rows.nth(1)).toContainText('Contact: No Email');
		expect((await fake(page)).adminLog.find((x: any) => x.op === 'adminTopUsers').args).toEqual({ limit: 50 });
	});

	test('Manage XP sets the new total (a bad number becomes 0) and reloads the list', async ({ page }) => {
		await seedFake(page, base('reikomuk@gmail.com', top));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-leaderboard').click();
		await page.getByTestId('ad-lb-edit').nth(1).click();
		await expect(page.getByTestId('ad-xp-dialog')).toContainText('Manage XP: Bo');
		await expect(page.getByTestId('ad-xp-input')).toHaveValue('500');
		await page.getByTestId('ad-xp-input').fill('2000');
		await page.getByTestId('ad-xp-save').click();
		await expect(page.getByTestId('ad-note')).toHaveText('Updated Bo to 2000 XP');
		await expect(page.getByTestId('ad-lb-row').first()).toContainText('Bo');
		expect((await fake(page)).adminLog.filter((x: any) => x.op === 'adminSetXp')).toEqual([{ op: 'adminSetXp', args: { uid: 'b', xp: 2000 } }]);
	});

	test('a refused update and an unreadable list are reported', async ({ page }) => {
		await seedFake(page, base('reikomuk@gmail.com', { ...top, adminWritesFail: true }));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-leaderboard').click();
		await page.getByTestId('ad-lb-edit').first().click();
		await page.getByTestId('ad-xp-save').click();
		await expect(page.getByTestId('ad-note')).toHaveText('Could not update.');
		await seedFake(page, base('reikomuk@gmail.com', { ...top, adminTopFail: true }));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-leaderboard').click();
		await expect(page.getByTestId('ad-lb-error')).toBeVisible();
	});

	test('axe', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base('reikomuk@gmail.com', top));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-leaderboard').click();
		await expect(page.getByTestId('ad-lb-row')).toHaveCount(4);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('Admin link in the Learn navigation', () => {
	test('only the admin sees an Admin tab; it opens /admin and is marked current', async ({ page }) => {
		await seedFake(page, base('reikomuk@gmail.com'));
		await page.goto('/home');
		const tab = page.getByTestId('tab-admin');
		await expect(tab).toHaveAttribute('href', '/admin');
		await expect(tab).toContainText('Admin');
		await tab.click();
		await expect(page).toHaveURL(/\/admin$/);
		await expect(page.getByTestId('tab-admin')).toHaveAttribute('aria-current', 'page');
	});
	test('anyone else, and guests, get no Admin tab', async ({ page }) => {
		await seedFake(page, base('ana@example.com'));
		await page.goto('/home');
		await expect(page.getByTestId('tab-people')).toBeVisible();
		await expect(page.getByTestId('tab-admin')).toHaveCount(0);
	});
});
