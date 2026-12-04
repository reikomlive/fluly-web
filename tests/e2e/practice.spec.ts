import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US', permissions: ['microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const ts = (ago: number) => ({ seconds: Math.floor(Date.now() / 1000) - ago, nanoseconds: 0 });
const post = (id: string, o: Record<string, unknown>) => ({ id, data: { userId: 'other', displayName: 'Otto', textContent: `Text ${id}`, language: 'en', relatedWords: [], correctionCount: 0, createdAt: ts(100), ...o } });
const base = (extra: Record<string, unknown> = {}) => ({
	sessionUid: 'u1',
	users: { u1: { email: 'a@b.c', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' } } },
	practicePosts: [post('help1', { language: 'en', createdAt: ts(50) }), post('comm1', { language: 'fr', textContent: 'Bonjour', createdAt: ts(60) }), post('mine1', { userId: 'u1', language: 'fr', textContent: 'Mon texte', createdAt: ts(70) })],
	...extra
});

test.describe('/practice', () => {
	test('guests are asked to sign in', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/practice');
		await expect(page.getByTestId('pr-guest')).toBeVisible();
	});
	test('merges posts to correct (native language) and community posts (learning language), newest first; own post has Delete not Correct', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/practice');
		await expect(page.getByTestId('pr-post')).toHaveCount(3);
		expect(await page.getByTestId('pr-post').locator('.content').allInnerTexts()).toEqual(['Text help1', 'Bonjour', 'Mon texte']);
		await expect(page.getByTestId('pr-delete')).toHaveCount(1);
		await expect(page.getByTestId('pr-correct')).toHaveCount(2);
		const log = (await fake(page)).practiceLog.filter((x: any) => x.op === 'getPracticePosts').map((x: any) => x.args.q.kind);
		expect(log).toEqual(['help', 'community', 'mine']);
	});
	test('my new post shows after publishing, even when it uses none of my words', async ({ page }) => {
		const w = { word: 'pomme', translation: 'apple', language: 'fr', status: 1, lastReviewed: { seconds: 1, nanoseconds: 0 }, createdAt: { seconds: 1, nanoseconds: 0 } };
		await seedFake(page, base({ vocab: { u1: { p: w } }, practicePosts: [post('help1', { language: 'en', createdAt: ts(50) })] }));
		await page.goto('/practice');
		await expect(page.getByTestId('pr-post')).toHaveCount(1);
		await page.getByTestId('pr-new').click();
		await page.getByTestId('pr-text').fill('Bonjour tout le monde');
		await page.getByTestId('pr-publish').click();
		await expect(page.getByTestId('pr-message')).toHaveText('Post published successfully!');
		await expect(page.getByTestId('pr-post').locator('.content').first()).toHaveText('Bonjour tout le monde');
	});
	test('load more pages 10 at a time', async ({ page }) => {
		const many = Array.from({ length: 14 }, (_, i) => post(`h${i}`, { language: 'en', createdAt: ts(1000 - i) }));
		await seedFake(page, base({ practicePosts: many }));
		await page.goto('/practice');
		await expect(page.getByTestId('pr-post')).toHaveCount(10);
		await page.getByTestId('pr-more').click();
		await expect(page.getByTestId('pr-post')).toHaveCount(14);
		await expect(page.getByTestId('pr-more')).toHaveCount(0);
	});
	test('publish a post', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/practice');
		await page.getByTestId('pr-new').click();
		await page.getByTestId('pr-publish').click();
		await expect(page.getByTestId('pr-form-message')).toHaveText('Please add either text or a voice note.');
		await page.getByTestId('pr-text').fill('Je mange une pomme');
		await page.getByTestId('pr-publish').click();
		await expect(page.getByTestId('pr-message')).toHaveText('Post published successfully!');
		const doc = (await fake(page)).practiceLog.find((x: any) => x.op === 'createPracticePost').args;
		expect(doc).toMatchObject({ userId: 'u1', displayName: 'Ana', textContent: 'Je mange une pomme', language: 'fr', correctionCount: 0 });
	});
	test('a failed publish says so', async ({ page }) => {
		await seedFake(page, base({ practiceWritesFail: true }));
		await page.goto('/practice');
		await page.getByTestId('pr-new').click();
		await page.getByTestId('pr-text').fill('x');
		await page.getByTestId('pr-publish').click();
		await expect(page.getByTestId('pr-form-message')).toHaveText('Failed to post. Please try again.');
	});
	test('correct a post, then read the corrections', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/practice');
		await page.getByTestId('pr-correct').first().click();
		await page.getByTestId('pr-submit-correction').click();
		await expect(page.getByTestId('pr-form-message')).toHaveText('Please provide both corrected text and feedback');
		await page.getByTestId('pr-corrected').fill('Fixed');
		await page.getByTestId('pr-feedback').fill('Because');
		await page.getByTestId('pr-submit-correction').click();
		await expect(page.getByTestId('pr-message')).toHaveText('Correction submitted!');
		await expect(page.getByTestId('pr-corrections').first()).toHaveText('1 Corrections');
		await page.getByTestId('pr-corrections').first().click();
		await expect(page.getByTestId('pr-correction')).toHaveCount(1);
		await expect(page.getByTestId('pr-correction')).toContainText('Because');
	});
	test('leaving the page with the corrections open closes their listener', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/practice');
		await page.getByTestId('pr-corrections').first().click();
		await expect(page.getByTestId('pr-corrections-dialog')).toBeVisible();
		await expect.poll(async () => page.evaluate(() => (window as any).__flulyFake.correctionListeners())).toBe(1);
		// client-side navigation (the fake backend lives on): a link elsewhere in the app
		await page.evaluate(() => {
			const a = document.createElement('a');
			a.href = '/settings';
			document.body.firstElementChild!.append(a);
			a.click();
		});
		await expect(page).toHaveURL(/\/settings$/);
		expect(await page.evaluate(() => (window as any).__flulyFake.correctionListeners())).toBe(0);
	});
	test('delete my post after confirming', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/practice');
		await page.getByTestId('pr-delete').click();
		await page.getByTestId('pr-delete-confirm').click();
		await expect(page.getByTestId('pr-post')).toHaveCount(2);
		await expect(page.getByTestId('pr-message')).toHaveText('Post deleted successfully');
	});
	test('?tab=practice on /home goes to /speak (the Speak tab); axe is clean', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base());
		await page.goto('/home?tab=practice');
		await expect(page).toHaveURL(/\/speak$/);
		await expect(page.getByTestId('rm-empty').or(page.getByTestId('rm-list'))).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('voice notes', () => {
	test('record, upload through a signed URL in my own folder, and publish the post with the URL', async ({ page }) => {
		await seedFake(page, base());
		const fn: Array<Record<string, string>> = [];
		const puts: Array<{ url: string; headers: Record<string, string>; size: number }> = [];
		await page.route('**/functions/v1/practice-upload', (r) => {
			fn.push(r.request().headers());
			return r.fulfill({ json: { path: 'u1/7.wav', signedUrl: 'https://store.test/storage/v1/object/upload/sign/practice_audio/u1/7.wav?token=t', publicUrl: 'https://store.test/storage/v1/object/public/practice_audio/u1/7.wav' } });
		});
		await page.route('https://store.test/**', (r) => {
			puts.push({ url: r.request().url(), headers: r.request().headers(), size: r.request().postDataBuffer()?.length ?? 0 });
			return r.fulfill({ json: { Key: 'practice_audio/u1/7.wav' } });
		});
		await page.route('**/storage/v1/object/practice_audio/**', (r) => r.fulfill({ status: 500, json: {} }));
		await page.goto('/practice');
		await page.getByTestId('pr-new').click();
		await page.getByTestId('pr-record').click();
		await expect(page.getByTestId('pr-record')).toHaveAttribute('aria-pressed', 'true', { timeout: 20000 });
		await page.waitForTimeout(1300);
		await page.getByTestId('pr-record').click();
		await expect(page.getByTestId('pr-drop-note')).toBeVisible();
		await page.getByTestId('pr-publish').click();
		await expect(page.getByTestId('pr-message')).toHaveText('Post published successfully!');
		expect(fn).toHaveLength(1);
		expect(fn[0]['x-fluly-firebase-authorization']).toMatch(/^Bearer .+/);
		expect(puts).toHaveLength(1);
		expect(puts[0].headers['x-upsert']).toBe('false');
		expect(puts[0].size).toBeGreaterThan(44 + 24000);
		const doc = (await fake(page)).practiceLog.find((x: any) => x.op === 'createPracticePost').args;
		expect(doc.audioUrl).toBe('https://store.test/storage/v1/object/public/practice_audio/u1/7.wav');
	});
	test('when the signed route is unavailable, the old direct upload is used', async ({ page }) => {
		await seedFake(page, base());
		await page.route('**/functions/v1/practice-upload', (r) => r.fulfill({ status: 503, json: { error: 'x' } }));
		const uploads: Array<{ url: string; headers: Record<string, string>; size: number }> = [];
		await page.route('**/storage/v1/object/practice_audio/**', (r) => {
			uploads.push({ url: r.request().url(), headers: r.request().headers(), size: r.request().postDataBuffer()?.length ?? 0 });
			return r.fulfill({ json: { Key: 'practice_audio/x' } });
		});
		await page.goto('/practice');
		await page.getByTestId('pr-new').click();
		await page.getByTestId('pr-record').click();
		await expect(page.getByTestId('pr-record')).toHaveAttribute('aria-pressed', 'true', { timeout: 20000 }); // the fake device can be slow to open when workers run in parallel
		await page.waitForTimeout(1300);
		await page.getByTestId('pr-record').click();
		await expect(page.getByTestId('pr-drop-note')).toBeVisible();
		await page.getByTestId('pr-publish').click(); // a note alone is enough
		await expect(page.getByTestId('pr-message')).toHaveText('Post published successfully!');
		expect(uploads).toHaveLength(1);
		expect(uploads[0].url).toMatch(/\/storage\/v1\/object\/practice_audio\/u1_\d+\.wav$/);
		expect(uploads[0].headers['x-upsert']).toBe('true');
		expect(uploads[0].headers['content-type']).toBe('audio/wav');
		expect(uploads[0].size).toBeGreaterThan(44 + 24000);
		const doc = (await fake(page)).practiceLog.find((x: any) => x.op === 'createPracticePost').args;
		expect(doc.audioUrl).toMatch(/\/storage\/v1\/object\/public\/practice_audio\/u1_\d+\.wav$/);
		expect(doc.storageProvider).toBe('supabase');
	});
	test('a failed upload keeps the dialog and says so', async ({ page }) => {
		await seedFake(page, base());
		await page.route('**/functions/v1/practice-upload', (r) => r.fulfill({ status: 503, json: { error: 'x' } }));
		await page.route('**/storage/v1/object/practice_audio/**', (r) => r.fulfill({ status: 403, json: { error: 'x' } }));
		await page.goto('/practice');
		await page.getByTestId('pr-new').click();
		await page.getByTestId('pr-record').click();
		await expect(page.getByTestId('pr-record')).toHaveAttribute('aria-pressed', 'true', { timeout: 20000 });
		await page.waitForTimeout(1300);
		await page.getByTestId('pr-record').click();
		await expect(page.getByTestId('pr-drop-note')).toBeVisible({ timeout: 10000 });
		await page.getByTestId('pr-publish').click();
		await expect(page.getByTestId('pr-form-message')).toHaveText('Could not upload the recording. Please try again.', { timeout: 10000 });
		await expect(page.getByTestId('pr-text')).toBeVisible();
	});
});

test.describe('/practice share (Round 6 polish)', () => {
	test('Share sends Flutter\'s practice text with the fluly.io link to a recent chat; axe is clean in light and dark at 360px', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		const chats = [{ id: 'cat_u1', data: { participants: ['u1', 'cat'], lastMessage: 'Salut', lastMessageTime: ts(600), lastSenderId: 'cat', isRead: true, unreadCount: 0, participantData: { u1: { name: 'Ana', photo: null }, cat: { name: 'Name cat', photo: null } } } }];
		await seedFake(page, base({ chats }));
		await page.setViewportSize({ width: 360, height: 740 });
		await page.goto('/practice');
		await expect(page.getByTestId('pr-share')).toHaveCount(3);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		for (const theme of ['light', 'dark']) {
			await page.evaluate((th) => (document.documentElement.dataset.theme = th), theme);
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${theme} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
		await page.getByTestId('pr-share').first().click();
		await expect(page.getByTestId('pr-share-dialog')).toBeVisible();
		await page.getByTestId('share-target').filter({ hasText: 'Name cat' }).click();
		const sent = (await fake(page)).chatLog.filter((x: any) => x.op === 'sendChatMessage');
		expect(sent).toHaveLength(1);
		expect(sent[0].args.text).toBe('Otto shared a practice post:\n\n"Text help1"\n\nCheck it out on Fluly!');
	});
});
