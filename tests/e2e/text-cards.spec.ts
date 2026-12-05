import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

// Text lessons are Flutter's TextLessonCard everywhere a lesson card is listed: title, the start of the text, "% known", never an empty thumbnail.
const profile = { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const signedIn = { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } };
const card = (id: string, over: Record<string, unknown> = {}) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner: 'system_storybooks', imageUrl: null, difficulty: 'A1', genre: 'daily_life', seriesId: null,
	seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none', ...over
});
const guided = [
	card('g1', { title: 'Ma soiree tranquille', owner: 'system_generated', preview: 'Ce soir, je reste a la maison et je lis un livre.' }),
	card('g2', { title: 'Sans apercu', owner: 'system_generated', tags: ['food', 'family'] }), // no text, no topic
	// A Firestore card has no lesson text: its preview is the topic; the card shows its info layout instead of white space.
	card('g3', {
		title: 'Se presenter', owner: 'system_generated', difficulty: 'A2', tags: ['neighbor', 'daily_life', 'greeting', 'food'], preview: 'Se presenter a un nouveau voisin', previewKind: 'topic',
		seriesId: 'system_generated_A2', seriesTitle: 'Guided Lessons \u00b7 A2', seriesIndex: 1, words: 310, metaText: 'secret meta text', userId: 'secret-user-id'
	})
];
const stories = [card('s1', { title: 'Le chat noir', preview: 'Il etait une fois un chat noir qui aimait la nuit.' }), card('s2', { title: 'Le chien blanc', preview: 'Un chien blanc court dans le parc.' })];
const video = card('v1', { title: 'Une video', type: 'video', owner: 'system_native', mediaKind: 'video', genre: 'drama' });

async function mock(page: Page) {
	const all = [...guided, ...stories, video];
	await page.route('**/catalog/cards/fr/manifest.json', (r) =>
		r.fulfill({ json: { language: 'fr', total: 6, pageSize: 50, sections: { guided: { count: 3, pages: 1 }, stories: { count: 2, pages: 1 }, native: { count: 1, pages: 1 } } } })
	);
	await page.route('**/catalog/cards/fr/guided/head.json', (r) => r.fulfill({ json: guided }));
	await page.route('**/catalog/cards/fr/guided/1.json', (r) => r.fulfill({ json: guided }));
	await page.route('**/catalog/cards/fr/stories/head.json', (r) => r.fulfill({ json: stories }));
	await page.route('**/catalog/cards/fr/stories/1.json', (r) => r.fulfill({ json: stories }));
	await page.route('**/catalog/cards/fr/native/head.json', (r) => r.fulfill({ json: [video] }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: all }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: all }));
	await page.route('**/catalog/cards/fr/all-words.json', (r) => r.fulfill({ json: {} }));
	await page.route('**/tatoeba/playlists/en_fr.json', (r) => r.fulfill({ status: 404, body: '' }));
}
const isTextCard = (c: ReturnType<Page['getByTestId']>) => expect(c).toHaveAttribute('data-text', '');
const noEmptyThumb = (c: ReturnType<Page['getByTestId']>) => expect(c.locator('.thumb')).toHaveCount(0);

test.describe('Text lesson cards', () => {
	test('Home: guided and story rows show the preview, a card with only its topic shows an info layout, a video keeps its thumbnail', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		await page.goto('/home');
		const g = page.getByTestId('row-guided').getByTestId('lesson-card');
		await expect(g).toHaveCount(3);
		await isTextCard(g.first());
		await noEmptyThumb(g.first());
		await expect(g.first().getByTestId('card-preview')).toHaveText('Ce soir, je reste a la maison et je lis un livre.');
		await expect(g.nth(1).getByTestId('card-info')).toBeVisible(); // nothing but the title: level, genre and tags
		await expect(g.nth(1).getByTestId('card-level')).toHaveText('A1 \u00b7 Beginner');
		await expect(g.nth(1).getByTestId('card-tags')).toHaveText('FoodFamily');
		await noEmptyThumb(g.nth(1));
		const s = page.getByTestId('lesson-card').filter({ hasText: 'Le chat noir' }).first();
		await isTextCard(s);
		await expect(s.getByTestId('card-preview')).toContainText('Il etait une fois un chat noir');
		const v = page.getByTestId('lesson-card').filter({ hasText: 'Une video' }).first();
		await expect(v).not.toHaveAttribute('data-text', '');
		await expect(v.locator('.thumb')).toHaveCount(1);
	});

	test('a card with only a topic shows the topic, level, genre, tags and length, and no ids', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		await page.goto('/home');
		const c = page.getByTestId('row-guided').getByTestId('lesson-card').nth(2);
		await expect(c.getByTestId('card-topic')).toHaveText('Se presenter a un nouveau voisin');
		await expect(c.getByTestId('card-level')).toHaveText('A2 \u00b7 Beginner');
		await expect(c.getByTestId('card-genre')).toHaveText('Daily life');
		await expect(c.getByTestId('card-tags').locator('.chip')).toHaveText(['Neighbor', 'Greeting', 'Food']); // three, the genre not repeated
		await expect(c.getByTestId('card-part')).toHaveText('Part 1');
		await expect(c.getByTestId('card-length')).toHaveText('310 words \u00b7 2 min read');
		await expect(c.getByTestId('card-preview')).toHaveCount(0);
		const text = (await c.innerText()) + (await c.evaluate((el) => el.outerHTML.replace(/<[^>]*>/g, ' ')));
		for (const hidden of ['g3', 'system_generated', 'secret', 'Guided Lessons', '2026', 'Groq', 'mistral']) expect(text).not.toContain(hidden);
		// the card is filled: its content reaches from the title to the bottom edge
		const box = await c.boundingBox();
		const last = await c.locator('.length').boundingBox();
		expect(box!.y + box!.height - (last!.y + last!.height)).toBeLessThan(40);
	});

	test('search and filters list text cards with their preview', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		await page.goto('/home');
		await page.getByTestId('home-search').click();
		await page.getByTestId('home-search-input').fill('chat');
		const found = page.getByTestId('search-results').getByTestId('lesson-card');
		await expect(found).toHaveCount(1);
		await isTextCard(found.first());
		await noEmptyThumb(found.first());
		await expect(found.first().getByTestId('card-preview')).toContainText('chat noir');
		await page.goto('/home');
		await expect(page.getByTestId('row-guided')).toBeVisible();
		await page.getByTestId('hf-open').click();
		await page.getByTestId('hf-global-Text').click();
		const results = page.getByTestId('hf-results').getByTestId('lesson-card');
		await expect(results).toHaveCount(5);
		for (let i = 0; i < 5; i++) {
			await isTextCard(results.nth(i));
			await noEmptyThumb(results.nth(i));
			await expect(results.nth(i).getByTestId(i === 1 || i === 2 ? 'card-info' : 'card-preview')).not.toHaveText('');
		}
	});

	test('the library shows an own text lesson with the start of its text', async ({ page }) => {
		await mock(page);
		await seedFake(page, {
			...signedIn,
			userLessons: { imp: { id: 'imp', userId: 'u1', title: 'Mine', language: 'fr', type: 'text', content: 'Le chat dort sur le canape.\n\nIl fait beau.', sentences: [], createdAt: '2026-02-01T00:00:00.000Z', isLocal: true } }
		});
		await page.goto('/library');
		const c = page.getByTestId('own-imported').getByTestId('lesson-card');
		await isTextCard(c.first());
		await noEmptyThumb(c.first());
		await expect(c.first().getByTestId('card-preview')).toHaveText('Le chat dort sur le canape. Il fait beau.');
	});

	test('a playlist lists text lessons with their preview', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		await page.goto('/playlist/stories');
		const c = page.getByTestId('lesson-card');
		await expect(c).toHaveCount(2);
		await isTextCard(c.first());
		await noEmptyThumb(c.first());
		await expect(c.nth(1).getByTestId('card-preview')).toHaveText('Un chien blanc court dans le parc.');
	});

	test('no accessibility violations in light and dark', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			await page.goto('/home');
			await expect(page.getByTestId('row-guided').getByTestId('card-preview').first()).toBeVisible();
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${scheme} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});
});
