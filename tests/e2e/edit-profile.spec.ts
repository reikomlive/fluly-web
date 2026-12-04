import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const DAY = 86_400_000;
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const doc = { bio: 'Hello', city: 'Lisbon', country: 'Portugal', createdAt: { seconds: Math.floor((Date.now() - 10 * DAY) / 1000), nanoseconds: 0 } };
const me = (levels: Record<string, string> = { fr: 'A1' }, extra: Record<string, unknown> = {}) => ({
	isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: Object.keys(levels), languageLevels: levels, displayName: 'Ana', email: 'a@b.c', topics: ['music'], learningGoal: 'travel', doc: { ...doc, ...extra }
});
const seed = (levels?: Record<string, string>, extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', pushSupported: false, users: { u1: { email: 'a@b.c', profile: me(levels, extra) } } });
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
const axe = async (page: Page) => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`);

/** A noisy PNG of the given size, made in the page (so it is big enough to be a real picture). */
async function png(page: Page, w: number, h: number): Promise<Buffer> {
	const b64 = await page.evaluate(
		({ w, h }) => {
			const c = document.createElement('canvas');
			c.width = w;
			c.height = h;
			const ctx = c.getContext('2d')!;
			for (let i = 0; i < 400; i++) {
				ctx.fillStyle = `rgb(${(i * 37) % 256},${(i * 91) % 256},${(i * 13) % 256})`;
				ctx.fillRect((i * 53) % w, (i * 29) % h, 60, 60);
			}
			return c.toDataURL('image/png').split(',')[1];
		},
		{ w, h }
	);
	return Buffer.from(b64, 'base64');
}

interface Uploads {
	fn: Array<{ headers: Record<string, string>; body: Record<string, string> }>;
	puts: Array<{ url: string; headers: Record<string, string>; body: Buffer }>;
}
async function mockUpload(page: Page, mode: 'ok' | 'down' | 'put-fails' = 'ok'): Promise<Uploads> {
	const u: Uploads = { fn: [], puts: [] };
	await page.route('**/functions/v1/practice-upload', (r) => {
		u.fn.push({ headers: r.request().headers(), body: r.request().postDataJSON() });
		if (mode === 'down') return r.fulfill({ status: 404, json: { error: 'x' } });
		const ext = r.request().postDataJSON().extension;
		return r.fulfill({ json: { path: `u1/7.${ext}`, signedUrl: `https://store.test/storage/v1/object/upload/sign/profile_pictures/u1/7.${ext}?token=t`, publicUrl: `https://store.test/storage/v1/object/public/profile_pictures/u1/7.${ext}` } });
	});
	await page.route('https://store.test/**', (r) => {
		if (r.request().method() !== 'PUT') return r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(0) });
		u.puts.push({ url: r.request().url(), headers: r.request().headers(), body: r.request().postDataBuffer() ?? Buffer.alloc(0) });
		return mode === 'put-fails' ? r.fulfill({ status: 500, json: {} }) : r.fulfill({ json: { Key: 'ok' } });
	});
	return u;
}

test.describe('edit profile: photo', () => {
	test('a picked picture is uploaded through a signed URL (kind profile) and saved as photoUrl', async ({ page }) => {
		await seedFake(page, seed());
		const up = await mockUpload(page);
		await page.goto('/edit_profile');
		await expect(page.getByTestId('photo-change')).toBeVisible();
		await page.getByTestId('photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await png(page, 300, 200) });
		await expect(page.getByTestId('photo-status')).toHaveText('Photo updated.');
		expect(up.fn).toHaveLength(1);
		expect(up.fn[0].headers['x-fluly-firebase-authorization']).toMatch(/^Bearer .+/);
		expect(up.fn[0].body).toEqual({ kind: 'profile', extension: 'png' });
		expect(up.puts).toHaveLength(1);
		expect(up.puts[0].headers['x-upsert']).toBe('false');
		expect(up.puts[0].headers['content-type']).toBe('image/png');
		const f = await fake(page);
		expect(f.profileUpdates.at(-1)).toEqual({ uid: 'u1', fields: { photoUrl: 'https://store.test/storage/v1/object/public/profile_pictures/u1/7.png' } });
		expect(f.authPhotos).toEqual(['https://store.test/storage/v1/object/public/profile_pictures/u1/7.png']);
		await settle(page);
		expect(await axe(page)).toEqual([]);
	});

	test('a big picture is shrunk to 1024 px before it is sent; a GIF is sent as it is', async ({ page }) => {
		await seedFake(page, seed());
		const up = await mockUpload(page);
		await page.goto('/edit_profile');
		await page.getByTestId('photo-input').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: await png(page, 3000, 1500) });
		await expect(page.getByTestId('photo-status')).toHaveText('Photo updated.');
		const dims = await page.evaluate(async (b64) => {
			const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
			const bmp = await createImageBitmap(new Blob([bytes]));
			return [bmp.width, bmp.height];
		}, up.puts[0].body.toString('base64'));
		expect(dims).toEqual([1024, 512]);
		expect(up.fn[0].body.extension).toMatch(/^(webp|png)$/);
		const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(2000, 1)]);
		await page.getByTestId('photo-input').setInputFiles({ name: 'anim.gif', mimeType: 'image/gif', buffer: gif });
		await expect.poll(() => up.puts.length).toBe(2);
		expect(up.puts[1].body.equals(gif)).toBe(true);
		expect(up.fn[1].body).toEqual({ kind: 'profile', extension: 'gif' });
	});

	test('too small, too large and not-a-picture files are refused before any request', async ({ page }) => {
		await seedFake(page, seed());
		const up = await mockUpload(page);
		await page.goto('/edit_profile');
		const input = page.getByTestId('photo-input');
		await input.setInputFiles({ name: 'tiny.png', mimeType: 'image/png', buffer: Buffer.alloc(500, 1) });
		await expect(page.getByTestId('photo-error')).toHaveText('File too small (500 bytes). Try a different photo.');
		await input.setInputFiles({ name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(11 * 1024 * 1024, 1) });
		await expect(page.getByTestId('photo-error')).toHaveText('File too large (11.0 MB). Limit is 10 MB.');
		await input.setInputFiles({ name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(5000, 1) });
		await expect(page.getByTestId('photo-error')).toHaveText('Choose a JPG, PNG, WebP or GIF picture.');
		expect(up.fn).toHaveLength(0);
		expect((await fake(page)).profileUpdates).toHaveLength(0);
	});

	test('when the server is down the person sees a plain error and the page keeps working', async ({ page }) => {
		await seedFake(page, seed());
		await mockUpload(page, 'down');
		await page.goto('/edit_profile');
		await page.getByTestId('photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await png(page, 300, 200) });
		await expect(page.getByTestId('photo-error')).toHaveText('Could not upload your photo. Please try again in a moment.');
		expect((await fake(page)).profileUpdates).toHaveLength(0);
		await expect(page.getByTestId('photo-change')).toBeEnabled();
		await page.getByTestId('pf-name').fill('Ana M');
		await page.getByTestId('pf-save').click();
		await expect(page).toHaveURL(/\/profile$/);
	});

	test('a failed upload to storage and an unreachable function both show the error', async ({ page }) => {
		await seedFake(page, seed());
		await mockUpload(page, 'put-fails');
		await page.goto('/edit_profile');
		await page.getByTestId('photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await png(page, 300, 200) });
		await expect(page.getByTestId('photo-error')).toBeVisible();
		await page.unroute('**/functions/v1/practice-upload');
		await page.route('**/functions/v1/practice-upload', (r) => r.abort());
		await page.getByTestId('photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await png(page, 300, 200) });
		await expect(page.getByTestId('photo-error')).toHaveText('Could not upload your photo. Please try again in a moment.');
		expect((await fake(page)).profileUpdates).toHaveLength(0);
	});
});

test.describe('edit profile: language pickers and levels', () => {
	test('the native picker filters as you type and works from the keyboard; focus returns to the button', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/edit_profile');
		const native = page.getByTestId('pf-native');
		await expect(native).toHaveAccessibleName(/Native language: English/);
		await native.focus();
		await page.keyboard.press('Enter');
		const box = page.getByRole('combobox', { name: 'Search languages' });
		const list = page.getByTestId('pf-native-list');
		await expect(box).toBeFocused();
		await expect(list.getByRole('option').first()).toBeVisible();
		const all = await list.getByRole('option').count();
		expect(all).toBeGreaterThan(100);
		await settle(page);
		expect(await axe(page)).toEqual([]);
		await page.keyboard.type('por');
		await expect(list.getByRole('option')).toHaveCount(1);
		await expect(list.getByRole('option').first()).toContainText('Portuguese');
		await box.fill('al');
		await expect(list.getByRole('option').first()).toContainText('Al');
		await expect.poll(() => list.getByRole('option').count()).toBeLessThan(60);
		await expect(box).toHaveAttribute('aria-activedescendant', /-o0$/);
		await page.keyboard.press('ArrowDown');
		await expect(box).toHaveAttribute('aria-activedescendant', /-o1$/);
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('End');
		await page.keyboard.press('Home');
		await expect(box).toHaveAttribute('aria-activedescendant', /-o0$/);
		const first = ((await list.getByRole('option').first().textContent()) ?? '').replace(/^\s*\S+\s/, '').trim();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('pf-native-dialog')).toHaveCount(0);
		await expect(native).toBeFocused();
		await expect(native).toHaveAccessibleName(new RegExp(`Native language: .*${first}`));
	});

	test('no match shows a message; Escape closes without changing anything', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/edit_profile');
		await page.getByTestId('pf-native').click();
		await page.getByTestId('pf-native-search').fill('zzzzqq');
		await expect(page.getByTestId('pf-native-count')).toHaveText('No languages found');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('pf-native')).toBeFocused();
		await expect(page.getByTestId('pf-native')).toHaveAccessibleName(/English/);
	});

	test('a language can be added from the full list (the native language is not offered) and starts at "A1 - Newcomer"; removing drops its level', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/edit_profile');
		await page.getByTestId('pf-add').click();
		await page.getByTestId('pf-add-search').fill('english');
		await expect(page.getByTestId('pf-add-count')).toHaveText('No languages found');
		await page.getByTestId('pf-add-search').fill('swahili');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('pf-level-sw')).toHaveValue('A1 - Newcomer');
		await page.getByTestId('pf-add').click();
		await page.getByTestId('pf-add-search').fill('ital');
		await page.getByTestId('pf-add-opt-it').click();
		await page.getByTestId('pf-target-rm-it').click();
		await page.getByTestId('pf-save').click();
		await expect(page).toHaveURL(/\/profile$/);
		const u = (await fake(page)).profileUpdates[0].fields;
		expect(u.targetLanguages).toEqual(['fr', 'sw']);
		expect(u.languageLevels).toEqual({ fr: 'A1', sw: 'A1 - Newcomer' });
	});

	test('both level formats are read; untouched levels keep their format; a change writes the long form', async ({ page }) => {
		await seedFake(page, seed({ fr: 'A2 - Elementary', de: 'b1', es: 'C2 - Proficient', it: 'A2 – Elementary' }));
		await page.goto('/edit_profile');
		await expect(page.getByTestId('pf-level-fr')).toHaveValue('A2 - Elementary');
		await expect(page.getByTestId('pf-level-de')).toHaveValue('B1 - Intermediate');
		await expect(page.getByTestId('pf-level-es')).toHaveValue('C2 - Proficient');
		await expect(page.getByTestId('pf-level-it')).toHaveValue('A2 - Elementary');
		await page.getByTestId('pf-level-fr').selectOption('C1 - Advanced');
		await page.getByTestId('pf-save').click();
		await expect(page).toHaveURL(/\/profile$/);
		expect((await fake(page)).profileUpdates[0].fields.languageLevels).toEqual({ fr: 'C1 - Advanced', de: 'b1', es: 'C2 - Proficient', it: 'A2 – Elementary' });
	});

	test('the public profile shows the short level for the long format', async ({ page }) => {
		await seedFake(page, { ...seed(), userDocs: { u2: { displayName: 'Eve', targetLanguages: ['fr'], languageLevels: { fr: 'B2 - Upper Intermediate' } } } });
		await page.goto('/profile-details/u2');
		await expect(page.getByTestId('pp-lang-learns')).toContainText('B2');
		await expect(page.getByTestId('pp-lang-learns')).not.toContainText('UPPER');
	});
});

test.describe('profile suggestion: photo', () => {
	const KEY = (s: string) => `flutter.profile_prompt_v1_u1_${s}`;
	async function openInbox(page: Page) {
		await page.addInitScript(([k]) => {
			if (!sessionStorage.getItem('__pp')) {
				sessionStorage.setItem('__pp', '1');
				localStorage.setItem(k, '2');
			}
		}, [KEY('visits_5')]);
		await page.clock.install({ time: Date.now() });
		await page.goto('/speak');
		await expect(page.locator('[data-testid^="tab-"]').first()).toBeVisible();
		await page.clock.runFor(9000);
	}

	test('with no photo the card asks for one; choosing a picture uploads it, closes the sheet and removes the card', async ({ page }) => {
		await seedFake(page, { ...seed(), rooms: [] });
		const up = await mockUpload(page);
		await openInbox(page);
		await expect(page.getByTestId('pp-card')).toContainText('Help conversation partners recognize you');
		await expect(page.getByTestId('pp-action')).toHaveText('Add a photo');
		await page.getByTestId('pp-action').click();
		await expect(page.getByTestId('pp-sheet')).toBeVisible();
		await settle(page);
		expect(await axe(page)).toEqual([]);
		await page.getByTestId('photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await png(page, 200, 200) });
		await expect(page.getByTestId('pp-sheet')).toHaveCount(0);
		await expect(page.getByTestId('pp-card')).toHaveCount(0);
		expect(up.fn[0].body).toEqual({ kind: 'profile', extension: 'png' });
		expect((await fake(page)).profileUpdates.at(-1).fields.photoUrl).toBe('https://store.test/storage/v1/object/public/profile_pictures/u1/7.png');
	});

	test('an upload error is shown in the sheet and the card stays', async ({ page }) => {
		await seedFake(page, { ...seed(), rooms: [] });
		await mockUpload(page, 'down');
		await openInbox(page);
		await page.getByTestId('pp-action').click();
		await page.getByTestId('photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await png(page, 200, 200) });
		await expect(page.getByTestId('photo-error')).toBeVisible();
		await expect(page.getByTestId('pp-sheet')).toBeVisible();
		await page.getByTestId('pp-cancel').click();
		await expect(page.getByTestId('pp-action')).toBeFocused();
	});
});
