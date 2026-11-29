import { expect, test, type Page } from '@playwright/test';
import { enterBirthday, ready, seedFake } from './helpers';

test.use({ locale: 'en-US' });
const done = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com' };

const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const flush = (page: Page) => page.evaluate(() => (window as any).__flulyAnalytics.flush());
const events = (batches: Array<{ payload: { rows: string } }>) => batches.flatMap((b) => JSON.parse(b.payload.rows).map((r: { event: string; detail?: string; value?: number }) => r));

async function startAnalytics(page: Page) {
	await page.locator('#lesson-text').focus(); // interaction starts the reader and the analytics journal
	await page.waitForFunction(() => !!(window as any).__flulyAnalytics);
}

test.describe('analytics journal', () => {
	test('a guest lesson view writes valid batches (platform web, uid empty, preAuth true) to the shared queue keys', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await startAnalytics(page);
		await page.waitForTimeout(300);
		await flush(page);
		const f = await fake(page);
		expect(f.analytics.length).toBeGreaterThan(0);
		for (const b of f.analytics) {
			expect(b.ruleOk, JSON.stringify(b.payload)).toBe(true); // checked against the analyticsJournal rule
			expect(b.payload).toMatchObject({ uid: '', preAuth: true, platform: 'web' });
			expect(b.authUid).toBeNull();
		}
		const ev = events(f.analytics).map((r: { event: string }) => r.event);
		expect(ev).toEqual(expect.arrayContaining(['firstLaunch', 'foreground', 'lessonStarted', 'language']));
		expect(events(f.analytics).find((r: { event: string }) => r.event === 'language').detail).toBe('en');
		const install = await page.evaluate(() => JSON.parse(localStorage.getItem('flutter.fluly_analytics_install_v1') ?? 'null'));
		expect(install).toMatch(/^[0-9a-f-]{36}$/);
		expect(f.analytics[0].payload.install).toBe(install);
		expect(await page.evaluate(() => JSON.parse(localStorage.getItem('flutter.fluly_analytics_queue_v1') ?? '[]'))).toEqual([]); // delivered
	});

	test('web vitals are collected nowhere: the backend drops unknown events, so no webVital rows are sent', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await startAnalytics(page);
		await page.mouse.click(10, 10);
		await page.evaluate(() => {
			Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
			document.dispatchEvent(new Event('visibilitychange'));
		});
		await page.waitForTimeout(500);
		await flush(page);
		const all = events((await fake(page)).analytics);
		expect(all.length).toBeGreaterThan(0);
		expect(all.filter((r: { event: string }) => r.event === 'webVital')).toEqual([]);
	});

	test('no analytics code or network use before the first interaction; a pointer interaction then queues and flushes', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		const requests: string[] = [];
		page.on('request', (r) => requests.push(r.url()));
		await page.goto('/lesson/fx_story_en');
		await page.waitForTimeout(1200);
		expect(await page.evaluate(() => (window as any).__flulyAnalytics ?? null)).toBeNull(); // journal not loaded
		expect(await page.evaluate(() => (window as any).__flulyFake ?? null)).toBeNull(); // no backend either
		expect(requests.filter((u) => /analytics|firestore|identitytoolkit/.test(u))).toEqual([]);
		await page.mouse.click(10, 10); // a real pointer interaction
		await page.waitForFunction(() => (window as any).__flulyFake?.analytics?.length > 0);
	});

	test('signing in tags later batches with the uid (preAuth false) and passes the rule under that auth', async ({ page }) => {
		await seedFake(page, { sessionUid: null, googleUid: 'u1', users: { u1: { email: 'ana@example.com', profile: done } } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await startAnalytics(page);
		await page.getByTestId('sign-in').click();
		await page.getByTestId('google').click();
		await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
		await page.evaluate(() => (window as any).__flulyAnalytics.journal.record('lessonCompleted'));
		await expect.poll(async () => (await page.evaluate(() => (window as any).__flulyAnalytics.journal.account))).toBe('u1');
		await flush(page);
		const f = await fake(page);
		const signed = f.analytics.filter((b: any) => b.payload.uid === 'u1');
		expect(signed.length).toBeGreaterThan(0);
		for (const b of signed) {
			expect(b.ruleOk).toBe(true);
			expect(b.authUid).toBe('u1');
			expect(b.payload.preAuth).toBe(false);
		}
		expect(f.analytics.every((b: any) => b.ruleOk)).toBe(true);
	});

	test('opting out stops recording, empties the queue and mirrors the choice to analyticsPreferences/{uid}', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'ana@example.com', profile: done } } });
		await page.route('**/catalog/cards/**', (r) => r.fulfill({ status: 404, body: '' }));
		await page.goto('/home');
		await expect(page.getByTestId('analytics-toggle')).toBeVisible();
		await page.waitForFunction(() => !!(window as any).__flulyAnalytics);
		await expect.poll(() => page.evaluate(() => (window as any).__flulyAnalytics.journal.account)).toBe('u1'); // session followed
		await page.getByTestId('analytics-toggle').uncheck();
		await expect.poll(async () => (await fake(page)).analyticsPreferenceWrites.length).toBe(1);
		const f = await fake(page);
		expect(f.analyticsPreferenceWrites[0]).toEqual({ uid: 'u1', data: { enabled: false }, ruleOk: true });
		const before = f.analytics.length;
		await page.evaluate(() => (window as any).__flulyAnalytics.journal.record('lessonStarted'));
		await flush(page);
		expect((await fake(page)).analytics.length).toBe(before);
		expect(await page.evaluate(() => JSON.parse(localStorage.getItem('flutter.fluly_product_analytics_enabled') ?? 'null'))).toBe(false);
		await page.reload(); // the choice survives a reload
		await expect(page.getByTestId('analytics-toggle')).not.toBeChecked();
	});

	test('analyticsPreferences/{uid}.enabled === false (set elsewhere) switches tracking off here', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'ana@example.com', profile: done } }, analyticsEnabled: { u1: false } });
		await page.route('**/catalog/cards/**', (r) => r.fulfill({ status: 404, body: '' }));
		await page.goto('/home');
		await page.waitForFunction(() => !!(window as any).__flulyAnalytics);
		await expect.poll(() => page.evaluate(() => (window as any).__flulyAnalytics.journal.enabled)).toBe(false);
		expect((await fake(page)).analyticsPreferenceWrites).toEqual([]); // not written back
	});

	test('a failed upload keeps the batch in the shared queue key for the next attempt', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {}, analyticsFail: true });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await startAnalytics(page);
		await page.waitForTimeout(300);
		await flush(page);
		const queued = await page.evaluate(() => JSON.parse(localStorage.getItem('flutter.fluly_analytics_queue_v1') ?? '[]'));
		expect(queued.length).toBeGreaterThan(0);
		expect(JSON.parse(queued[0]).platform).toBe('web');
		await page.evaluate(() => ((window as any).__flulyFake.analyticsFail = false));
		await flush(page);
		await expect.poll(async () => (await fake(page)).analytics.length).toBeGreaterThan(0);
		expect(await page.evaluate(() => JSON.parse(localStorage.getItem('flutter.fluly_analytics_queue_v1') ?? '[]'))).toEqual([]);
	});

	test('onboarding records its steps', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/onboarding');
		await page.getByTestId('lang-es').click();
		await enterBirthday(page);
		await page.getByTestId('level-B1').check();
		await page.route('**/catalog/cards/*/*/head.json', (r) => r.fulfill({ json: [] })); // B1: the guided first lesson step, nothing to offer
		await page.getByTestId('start').click();
		await page.getByTestId('guided-start').click();
		await expect(page).toHaveURL(/\/home$/);
		await page.waitForFunction(() => !!(window as any).__flulyAnalytics);
		await flush(page);
		const ev = events((await fake(page)).analytics);
		const names = ev.map((r: { event: string }) => r.event);
		for (const n of ['onboardingStarted', 'stepViewed', 'stepCompleted', 'language', 'level', 'onboardingCompleted']) expect(names).toContain(n);
	});
});
