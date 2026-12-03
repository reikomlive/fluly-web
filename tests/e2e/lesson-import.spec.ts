import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const signedIn = (page: Page, extra: Record<string, unknown> = {}) => seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, ...extra });
const VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

/** Opening the saved lesson is a full page load, which drops the fake: keep the import writes in sessionStorage so the test can read them after. */
async function keepWrites(page: Page) {
	await page.evaluate(() => {
		const w = (window as any).__flulyFake.importWrites as unknown[];
		const push = w.push.bind(w);
		w.push = (...docs: unknown[]) => {
			sessionStorage.setItem('test-import-writes', JSON.stringify([...JSON.parse(sessionStorage.getItem('test-import-writes') ?? '[]'), ...docs]));
			return push(...docs);
		};
	});
}
const writes = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('test-import-writes') ?? '[]'));

async function webTools(page: Page, answer: (body: any) => { status?: number; json: unknown }) {
	const calls: any[] = [];
	await page.route('**/functions/v1/web-tools', async (route) => {
		const body = route.request().postDataJSON();
		calls.push(body);
		const a = answer(body);
		await route.fulfill({ status: a.status ?? 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(a.json) });
	});
	return calls;
}

test.describe('lesson import', () => {
	test('guests get "Account Required", then the sign-in dialog', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/library');
		await page.getByTestId('import-open').click();
		await expect(page.getByTestId('import-account')).toBeVisible();
		await page.getByTestId('import-account-signin').click();
		await expect(page.getByTestId('import-account')).toHaveCount(0);
		await expect(page.getByRole('dialog')).toBeVisible();
	});

	test('pasted text: the first line becomes the title, Create saves LessonModel.toMap and opens the lesson', async ({ page }) => {
		await signedIn(page);
		await page.goto('/library');
		await page.getByTestId('import-open').click();
		await keepWrites(page);
		await page.getByTestId('import-text').fill('Le petit chat\nLe chat dort. Il fait beau!');
		await expect(page.getByTestId('import-title')).toHaveValue('Le petit chat');
		await page.getByTestId('import-create').click();
		await expect(page).toHaveURL(/\/lesson\/\d{16}$/);
		const [doc] = await writes(page);
		expect(doc).toMatchObject({ userId: 'u1', title: 'Le petit chat', language: 'fr', type: 'text', content: 'Le petit chat\nLe chat dort. Il fait beau!', sentences: ['Le petit chat\nLe chat dort.', 'Il fait beau!'], transcript: [], isLocal: false, isPublic: false, difficulty: 'intermediate', videoUrl: null });
		expect(page.url()).toContain(`/lesson/${doc.id}`);
	});

	test('nothing to import and no title are refused with Flutter\'s messages', async ({ page }) => {
		await signedIn(page);
		await page.goto('/library');
		await page.getByTestId('import-open').click();
		await page.getByTestId('import-create').click();
		await expect(page.getByTestId('import-error')).toHaveText('Title is required.');
		await page.getByTestId('import-title').fill('Vide');
		await page.getByTestId('import-create').click();
		await expect(page.getByTestId('import-error')).toHaveText('Add some content to continue.');
	});

	test('YouTube: title from oEmbed, automatic captions as editable SRT, thumbnail; saves a video lesson with its transcript', async ({ page }) => {
		await signedIn(page);
		const calls = await webTools(page, () => ({ json: { lines: [{ start: 0, end: 2, text: 'Bonjour.' }, { start: 2, end: 4.5, text: 'Ça va?' }] } }));
		await page.route('**/oembed?**', (r) => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ title: 'Une vidéo' }) }));
		await page.route('https://img.youtube.com/**', (r) => r.fulfill({ status: 204 }));
		await page.goto('/library');
		await page.getByTestId('import-open').click();
		await keepWrites(page);
		await page.getByTestId('import-link').fill(VIDEO);
		await page.getByTestId('import-load').click();
		await expect(page.getByTestId('import-video')).toBeVisible();
		await expect(page.getByTestId('import-title')).toHaveValue('Une vidéo');
		await expect(page.getByTestId('import-subtitles')).toHaveValue(/00:00:02,000 --> 00:00:04,500\nÇa va\?/);
		expect(calls[0]).toEqual({ action: 'captions', videoId: 'dQw4w9WgXcQ', language: 'fr' });
		await page.getByTestId('import-create').click();
		await expect(page).toHaveURL(/\/lesson\/\d{16}$/);
		const [doc] = await writes(page);
		expect(doc).toMatchObject({ type: 'video', videoUrl: VIDEO, imageUrl: 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg', content: 'Bonjour. Ça va?', transcript: [{ text: 'Bonjour.', start: 0, end: 2 }, { text: 'Ça va?', start: 2, end: 4.5 }] });
	});

	test('YouTube without captions: the warning, then subtitles are required, a pasted VTT works', async ({ page }) => {
		await signedIn(page);
		await webTools(page, () => ({ status: 422, json: { error: 'Automatic subtitles are unavailable for this video.' } }));
		await page.route('**/oembed?**', (r) => r.fulfill({ status: 404, body: '' }));
		await page.route('https://img.youtube.com/**', (r) => r.fulfill({ status: 204 }));
		await page.goto('/library');
		await page.getByTestId('import-open').click();
		await keepWrites(page);
		await page.getByTestId('import-link').fill('https://youtu.be/dQw4w9WgXcQ');
		await page.getByTestId('import-link').press('Enter');
		await expect(page.getByTestId('import-warning')).toContainText('Automatic subtitles are unavailable');
		await expect(page.getByTestId('import-title')).toHaveValue('YouTube video');
		await page.getByTestId('import-create').click();
		await expect(page.getByTestId('import-error')).toHaveText('Paste subtitle content to continue.');
		await page.getByTestId('import-subtitles').fill('WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nSalut.');
		await page.getByTestId('import-create').click();
		await expect(page).toHaveURL(/\/lesson\/\d{16}$/);
		expect((await writes(page))[0].transcript).toEqual([{ text: 'Salut.', start: 1, end: 3 }]);
	});

	test('article link: web-tools article fills the title and the text; a failure falls back to pasting', async ({ page }) => {
		await signedIn(page);
		let fail = false;
		const calls = await webTools(page, () => (fail ? { status: 422, json: { error: 'x' } } : { json: { title: 'Un article', content: 'Premier paragraphe. Deuxième phrase.' } }));
		await page.goto('/library');
		await page.getByTestId('import-open').click();
		await keepWrites(page);
		await page.getByTestId('import-link').fill('https://example.org/a');
		await page.getByTestId('import-load').click();
		await expect(page.getByTestId('import-article')).toContainText('Premier paragraphe.');
		await expect(page.getByTestId('import-title')).toHaveValue('Un article');
		expect(calls[0]).toEqual({ action: 'article', url: 'https://example.org/a' });
		fail = true;
		await page.getByTestId('import-link').fill('https://example.org/b');
		await page.getByTestId('import-load').click();
		await expect(page.getByTestId('import-error')).toHaveText('This article could not be imported by its link. Copy the article text and paste it below.');
		await expect(page.getByTestId('import-text')).toBeVisible();
		fail = false;
		await page.getByTestId('import-link').fill('https://example.org/a');
		await page.getByTestId('import-load').click();
		await page.getByTestId('import-create').click();
		await expect(page).toHaveURL(/\/lesson\/\d{16}$/);
		expect((await writes(page))[0]).toMatchObject({ type: 'text', title: 'Un article', content: 'Premier paragraphe. Deuxième phrase.', sentences: ['Premier paragraphe.', 'Deuxième phrase.'] });
	});

	test('a refused save keeps the dialog open with a message', async ({ page }) => {
		await signedIn(page, { lessonWritesFail: true });
		await page.goto('/library');
		await page.getByTestId('import-open').click();
		await page.getByTestId('import-text').fill('Texte. Encore.');
		await page.getByTestId('import-create').click();
		await expect(page.getByTestId('import-error')).toHaveText('We could not save this lesson. Please try again.');
		await expect(page).toHaveURL(/\/library$/);
	});

	for (const [name, size] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]] as const)
		test(`${name}: the Import pill sits in the bottom right corner, not over the middle of the cards`, async ({ page }) => {
			await signedIn(page);
			await page.setViewportSize(size);
			await page.goto('/home');
			await expect(page.getByTestId('import-fab')).toBeVisible();
			const b = (await page.getByTestId('import-fab').boundingBox())!;
			expect(size.width - (b.x + b.width)).toBeLessThan(40);
			expect(size.height - (b.y + b.height)).toBeLessThan(48);
		});

	test('Home has the floating Import pill; axe is clean with the dialog open; nothing overflows at 360px', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await signedIn(page);
		await page.setViewportSize({ width: 360, height: 740 });
		await page.goto('/home');
		await page.getByTestId('import-fab').click();
		await expect(page.getByTestId('import-dialog')).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
