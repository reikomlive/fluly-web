import { expect } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const done = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com' };

test.describe('unknown URLs', () => {
	test('answer with the prerendered 404 page, status 404, noindex, nothing from Firestore', async ({ request }) => {
		for (const path of ['/definitely-missing', '/lesson-x/nope', '/catalog/lessons/nope.json']) {
			const res = await request.get(path);
			expect(res.status(), path).toBe(404);
			const html = await res.text();
			expect(html, path).toContain('Page not found');
			expect(html, path).toContain('<meta name="robots" content="noindex"');
		}
	});
});

test.describe('landing page at /', () => {
	test('guests see the landing page; the page ships no framework script', async ({ page, request }) => {
		await page.goto('/');
		await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn a New Language');
		const html = await (await request.get('/')).text();
		expect(html).not.toMatch(/<script[^>]+src=/);
		expect(html).not.toContain('/_app/immutable/entry');
	});

	test('the inline script reads only the non-sensitive hint (no uid, no token)', async ({ request }) => {
		const html = await (await request.get('/')).text();
		const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('fluly_web.signed_in')) ?? '';
		expect(inline).toContain("localStorage.getItem('fluly_web.signed_in')==='1'");
		expect(inline).not.toMatch(/uid|token|firebase|indexedDB/i);
	});

	test('a signed-in hint sends the visitor to /home', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'ana@example.com', profile: done } } });
		await page.addInitScript(() => localStorage.setItem('fluly_web.signed_in', '1'));
		await page.goto('/');
		await expect(page).toHaveURL(/\/home$/);
	});

	test('signed in: "Fluly home" in the learn area opens the landing page instead of bouncing back to /home', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'ana@example.com', profile: done } } });
		await page.addInitScript(() => localStorage.setItem('fluly_web.signed_in', '1'));
		await page.goto('/home');
		await page.getByTestId('tab-site').click();
		await expect(page).toHaveURL(/\/$/);
		await page.waitForTimeout(400);
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	});

	test('/?tab=library becomes /home?tab=library (old Flutter link) even without a hint', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'ana@example.com', profile: done } } });
		const seen: string[] = [];
		page.on('framenavigated', (f) => f === page.mainFrame() && seen.push(f.url()));
		await page.goto('/?tab=library&x=1');
		await expect(page).toHaveURL(/\/library$/); // /home?tab=library then moves to the library route
		expect(seen.some((u) => /\/home\?tab=library&x=1$/.test(u))).toBe(true);
	});

	test('signing in sets the hint and signing out clears it', async ({ page }) => {
		await seedFake(page, { sessionUid: null, googleUid: 'u1', users: { u1: { email: 'ana@example.com', profile: done } } });
		await page.goto('/lesson/fx_story_en');
		await page.locator('#lesson-text').focus();
		await page.getByTestId('sign-in').click();
		await page.getByTestId('google').click();
		await expect.poll(() => page.evaluate(() => localStorage.getItem('fluly_web.signed_in'))).toBe('1');
		expect(await page.evaluate(() => localStorage.getItem('fluly_web.signed_in'))).toBe('1');
		await page.evaluate(() => (window as any).__flulyFake.setSession(null)); // signed out elsewhere (Settings or another tab)
		await expect(page.getByTestId('sign-in')).toBeVisible();
		expect(await page.evaluate(() => localStorage.getItem('fluly_web.signed_in'))).toBeNull();
	});

	test('a stale hint sends a guest away at most once: the hop clears the hint and the next visit shows the landing page', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => {
			// seed the stale hint on the very first document only (an init script runs on every navigation)
			if (!sessionStorage.getItem('seeded')) {
				sessionStorage.setItem('seeded', '1');
				localStorage.setItem('fluly_web.signed_in', '1');
			}
		});
		await page.goto('/');
		await expect(page).toHaveURL(/\/onboarding$/); // one hop: / -> /home -> /onboarding
		await expect.poll(() => page.evaluate(() => localStorage.getItem('fluly_web.signed_in'))).toBeNull();
		await page.goto('/');
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByRole('heading', { level: 1 })).toContainText('Learn a New Language');
	});
});
