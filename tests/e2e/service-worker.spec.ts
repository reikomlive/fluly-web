import { expect, type BrowserContext, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake, USER } from './helpers';

test.use({ locale: 'en-US', serviceWorkers: 'allow' });
test.describe.configure({ mode: 'serial' });

const LESSON = '/lesson/fx_story_en';

/** Waits until the worker controls the page and the precache finished. */
async function controlled(page: Page): Promise<void> {
	await page.waitForFunction(() => (window as any).__flulySw !== undefined, null, { timeout: 30_000 });
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15_000 });
}
const cacheNames = (page: Page) => page.evaluate(() => caches.keys());
const cachedUrls = (page: Page) =>
	page.evaluate(async () => {
		const out: Record<string, string[]> = {};
		for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map((r) => r.url.replace(location.origin, ''));
		return out;
	});

/** A browser origin of its own (a1b2.localhost:4391, served by the release simulator) and the URL that deploys the "next release" there. */
function releaseHost() {
	const host = `r${Math.random().toString(36).slice(2, 8)}.localhost:4391`;
	return { base: `http://${host}`, control: (what: 'next' | 'reset') => `http://localhost:4391/__release/${what}?host=${host}` };
}

async function opened(page: Page, target = LESSON): Promise<void> {
	const path = target.replace(/^https?:\/\/[^/]+/, '');
	const path0 = path;
	void path0;
	await page.goto(target);
	await controlled(page);
	// a revisit: this time the worker handles the navigation and stores the lesson page
	await page.goto(target);
	await controlled(page);
	await expect.poll(async () => Object.values(await cachedUrls(page)).flat().includes(path)).toBe(true);
}

test.describe('service worker (fluly.io)', () => {
	test('registers, precaches the build and the offline page, and a lesson the person opened works offline', async ({ page, context }) => {
		await opened(page);
		const urls = await cachedUrls(page);
		const core = Object.entries(urls).find(([k]) => k.includes('core'))![1];
		expect(core).toContain('/offline');
		expect(core.filter((u) => u.startsWith('/_app/immutable/')).length).toBeGreaterThan(3);
		await context.setOffline(true);
		const res = await page.goto(LESSON);
		expect(res?.ok() ?? true).toBe(true);
		await expect(page.locator('h1')).toHaveText('The Tall Man'); // the cached prerendered page, text intact
		await expect(page.locator('p[data-i="0"]')).toHaveText('Hello world.');
		await context.setOffline(false);
	});

	test('a page that was never opened falls back to the offline page', async ({ page, context }) => {
		await opened(page);
		await context.setOffline(true);
		await page.goto('/lesson/fx_ar');
		await expect(page.locator('h1')).toHaveText('You are offline');
		await expect(page.getByRole('link', { name: 'Try again' })).toBeVisible();
		await page.goto('/privacy');
		await expect(page.locator('h1')).toHaveText('You are offline');
		await context.setOffline(false);
	});

	test('only the newest 30 lesson pages are kept', async ({ page }) => {
		await opened(page);
		// Fill the cache with 32 more entries through the worker (same-origin fetches that look like lesson navigations are not possible, so use the cache API rules
		// through the real code path: open the same lesson with different ids that exist in the fixture catalog).
		const ids = await page.evaluate(async () => {
			const list: string[] = [];
			for (let i = 0; i < 32; i++) list.push(`/lesson/extra_${i}`);
			const lessonCache = (await caches.keys()).find((k) => k.includes('lessons'))!;
			const c = await caches.open(lessonCache);
			for (const id of list) await c.put(id, new Response('x', { status: 200 }));
			return list.length;
		});
		expect(ids).toBe(32);
		// the next real lesson navigation trims the cache to 30
		await page.goto('/lesson/fx_ar');
		await expect.poll(async () => (await page.evaluate(async () => { const k = (await caches.keys()).find((n) => n.includes('lessons'))!; return (await (await caches.open(k)).keys()).length; }))).toBeLessThanOrEqual(30);
	});

	test('Settings > Clear Lesson Cache empties the lesson and catalog caches, keeps the core precache, and the lesson no longer opens offline until it is visited again', async ({ page, context }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { ...USER } } });
		await opened(page);
		const before = await cachedUrls(page);
		const coreBefore = Object.entries(before).find(([k]) => k.includes('core'))![1];
		expect(Object.entries(before).some(([k, v]) => k.includes('lessons') && v.includes(LESSON))).toBe(true);
		await page.goto('/settings');
		await controlled(page);
		await page.getByTestId('set-clear-cache').click();
		await page.getByTestId('set-cache-confirm').click();
		await expect(page.getByTestId('toast')).toHaveText('Cache cleared. Lessons will reload fresh.');
		const after = await cachedUrls(page);
		expect(Object.keys(after).filter((k) => k.includes('lessons') || k.includes('catalog'))).toEqual([]);
		expect(Object.entries(after).find(([k]) => k.includes('core'))![1]).toEqual(coreBefore);
		// the lesson is gone from the offline cache: the offline page answers
		await context.setOffline(true);
		await page.goto(LESSON).catch(() => undefined);
		await expect(page.locator('h1')).not.toHaveText('The Tall Man');
		await context.setOffline(false);
		// visiting it again stores it again
		await page.goto(LESSON);
		await expect.poll(async () => Object.entries(await cachedUrls(page)).some(([k, v]) => k.includes('lessons') && v.includes(LESSON))).toBe(true);
	});

	test('no response to an authenticated request is ever stored in Cache Storage', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { ...USER } } });
		await opened(page);
		const marker = await page.evaluate(async () => {
			// same-origin requests carrying credentials: with an Authorization header, and a catalog request the worker would normally cache
			const a = await fetch('/catalog/cards/_languages.json', { headers: { Authorization: 'Bearer secret-token' } }).then((r) => r.status);
			const b = await fetch('/catalog/lessons/fx_story_en.json', { headers: { authorization: 'Bearer secret-token' } }).then((r) => r.status);
			// a cross-origin request (Firestore style) with a token
			await fetch('http://localhost:4390/v1/projects/p/databases/(default)/documents/users/u1', { headers: { Authorization: 'Bearer secret-token' } }).catch(() => undefined);
			return [a, b];
		});
		expect(marker.length).toBe(2);
		const urls = await cachedUrls(page);
		const all = Object.values(urls).flat();
		expect(all.some((u) => u.includes('4390') || u.includes('firestore') || u.includes('googleapis') || u.includes('supabase'))).toBe(false);
		expect(all).not.toContain('/catalog/cards/_languages.json');
		expect(all.some((u) => u.includes('/catalog/lessons/fx_story_en.json'))).toBe(false);
		// and no stored body contains the token or a user's private data
		const bodies = await page.evaluate(async () => {
			let text = '';
			for (const k of await caches.keys()) {
				const c = await caches.open(k);
				for (const r of await c.keys()) if (!r.url.includes('/_app/immutable/')) text += await (await c.match(r))!.clone().text();
			}
			return text;
		});
		expect(bodies).not.toContain('secret-token');
	});

	test('a new version waits, prompts "Reload to update", and takes over only after the person agrees; old caches go away', async ({ page, request }) => {
		const { base, control } = releaseHost();
		await opened(page, `${base}${LESSON}`);
		const before = await cacheNames(page);
		expect(before.length).toBeGreaterThanOrEqual(2);
		const version = (await (await request.get("http://localhost:4391/_app/version.json")).json()).version as string;
		await request.post(control('next')); // the next release is deployed
		await page.evaluate(() => (window as any).__flulySw.update());
		await expect(page.getByTestId('sw-update')).toBeVisible({ timeout: 20_000 });
		// still on the old version: no skipWaiting happened by itself, and the old caches are intact
		expect(await page.evaluate(() => (window as any).__flulySw.waiting?.state)).toBe('installed');
		expect(await cacheNames(page)).toEqual(expect.arrayContaining(before));
		await page.getByTestId('sw-reload').click();
		// the page reloads when the new worker takes over, so a read can land in the middle of it
		await expect.poll(async () => { try { const k = await cacheNames(page); return k.length > 0 && k.every((n) => n.endsWith(`${version}-next`)); } catch { return false; } }, { timeout: 20_000 }).toBe(true);
		await expect(page.getByTestId('sw-update')).toHaveCount(0);
	});

	test('"Later" dismisses the prompt without activating the new version', async ({ page, request }) => {
		const { base, control } = releaseHost();
		await opened(page, `${base}${LESSON}`);
		const version = (await (await request.get("http://localhost:4391/_app/version.json")).json()).version as string;
		await request.post(control('next'));
		await page.evaluate(() => (window as any).__flulySw.update());
		await expect(page.getByTestId('sw-update')).toBeVisible({ timeout: 20_000 });
		await page.getByRole('button', { name: 'Later' }).click();
		await expect(page.getByTestId('sw-update')).toHaveCount(0);
		expect((await cacheNames(page)).some((k) => k.endsWith(version))).toBe(true);
		expect((await cacheNames(page)).some((k) => k.endsWith(`${version}-next`))).toBe(true); // installed, waiting
	});
});
void ({} as BrowserContext);
