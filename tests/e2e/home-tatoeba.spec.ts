import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { ready, seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

// The Tatoeba playlists of the Home (HomeScreen._loadTatoebaPlaylists, GuidedCoursesSection, _updateFilters): the Beginner, Intermediate and
// Advanced tabs of Guided courses and the filters list one card per playlist of the signed-in person's language pair; opening one plays its first part.
const guidedCard = (id: string, difficulty: string) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'video', owner: 'system_course', imageUrl: null, difficulty, genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'video'
});
const profile = { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const signedIn = { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } };
const kept = (n: number, word: string) => Array.from({ length: n }, (_, i) => [`${word} ${i + 1}.`, `Native ${word} ${i + 1}.`]);
// 30 beginner sentences are two parts of 15, 14 intermediate one part, no advanced ones.
const playlists = { beginner: kept(30, 'Salut'), intermediate: kept(14, 'Bonjour tout le monde'), advanced: [] };

async function mockTranslationRoutes(page: Page) {
	await page.route('https://translate.googleapis.com/**', (r) => r.fulfill({ json: [[['google', 'x', null, null, 1]], null, 'en'] }));
}

async function mock(page: Page, file: unknown = playlists) {
	const guided = [guidedCard('b1', 'beginner'), guidedCard('i1', 'intermediate'), guidedCard('a1', 'advanced')];
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 3, pageSize: 50, sections: { guided: { count: 3, pages: 1 } } } }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: guided }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: guided }));
	await page.route('**/catalog/cards/fr/all-words.json', (r) => r.fulfill({ json: {} }));
	await page.route('**/catalog/cards/fr/guided/head.json', (r) => r.fulfill({ json: guided }));
	await page.route('**/tatoeba/playlists/en_fr.json', (r) => (file === null ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ json: file })));
}
const cards = (page: Page) => page.getByTestId('row-guided').getByTestId('lesson-card');
const FIRST = 'tatoeba_fr_beginner_part1';

test.describe('Home: Tatoeba playlists in Guided courses', () => {
	test('a level tab starts with the playlist of that level; All and a level with no sentences show none', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		await page.goto('/home');
		await expect(cards(page)).toHaveCount(3); // All: the three lessons, no Tatoeba card
		await page.getByRole('tab', { name: 'Beginner' }).click();
		await expect(cards(page)).toHaveCount(2);
		await expect(cards(page).first()).toContainText('\u{1F1EB}\u{1F1F7} French Beginner – Part 1'); // before the guided lesson
		await expect(cards(page).first().getByTestId('card-preview')).toHaveText('Salut 1. Salut 2. Salut 3. Salut 4. Salut 5. Salut 6. Salut 7. Salut 8. Salut 9. Salut 10. Salut 11. Salut 12. Salut 13. Salut 14. Salut 15.');
		await expect(cards(page).nth(1)).toContainText('Lesson b1');
		await page.getByRole('tab', { name: 'Intermediate' }).click();
		await expect(cards(page).first()).toContainText('French Intermediate – Part 1');
		await expect(cards(page)).toHaveCount(2);
		await page.getByRole('tab', { name: 'Advanced' }).click();
		await expect(cards(page)).toHaveText([/Lesson a1/]);
		await page.getByRole('tab', { name: 'Imported' }).click();
		await expect(page.getByTestId('guided-none')).toBeVisible();
	});

	test('opening the card plays its first part, with the playlist of both parts beside the reader', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		await page.goto('/home');
		await page.getByRole('tab', { name: 'Beginner' }).click();
		await cards(page).first().click();
		// The reader strips ?play=1 as soon as it starts the lesson, so the URL is only asserted after that: the lesson opened, and it plays.
		await expect(page).toHaveURL(new RegExp(`/lesson/${FIRST}(\\?play=1)?$`));
		await expect(page.getByRole('heading', { level: 1 })).toContainText('French Beginner – Part 1');
		await expect(page.locator('article')).toContainText('Salut 15.');
		await expect(page.locator('article')).not.toContainText('Salut 16.');
		await expect(page.getByTestId('playlist-count')).toBeVisible();
		await expect(page.getByTestId('playlist-next')).toContainText('French Beginner – Part 2');
		await expect(page).toHaveURL(new RegExp(`/lesson/${FIRST}$`));
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
	});

	test('a playlist of one part opens that lesson without the playlist', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		await page.goto('/home');
		await page.getByRole('tab', { name: 'Intermediate' }).click();
		await cards(page).first().click();
		await expect(page).toHaveURL(/\/lesson\/tatoeba_fr_intermediate_part1$/);
		await expect(page.locator('article')).toContainText('Bonjour tout le monde 14.');
	});

	test('a lesson of the playlist opens by its link too (a reload), from the same pair file', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		await page.goto('/lesson/tatoeba_fr_beginner_part2');
		await expect(page.getByRole('heading', { level: 1 })).toContainText('French Beginner – Part 2');
		await expect(page.locator('article')).toContainText('Salut 16.');
	});

	test('the filters list the playlist cards with the lessons: Difficulty and Level match, Videos and Audio leave them out', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		await page.goto('/home');
		await expect(cards(page).first()).toBeVisible();
		await page.getByTestId('hf-open').click();
		await page.getByTestId('hf-difficulty-beginner').click();
		await expect(page.getByTestId('hf-results').getByTestId('lesson-card')).toHaveText([/Lesson b1|French Beginner/, /Lesson b1|French Beginner/]);
		await expect(page.getByTestId('hf-results')).toContainText('French Beginner – Part 1');
		await page.getByTestId('hf-open').click();
		await page.getByTestId('hf-global-Text').click();
		await expect(page.getByTestId('hf-results').getByTestId('lesson-card')).toHaveCount(1); // the video lesson is not text
		await page.getByTestId('hf-open').click();
		await page.getByTestId('hf-global-Videos').click();
		await expect(page.getByTestId('hf-results')).not.toContainText('French Beginner');
	});

	test('a guest gets no Tatoeba card on the Home; a Tatoeba link they open uses their browser\'s native language', async ({ page }) => {
		await mock(page);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/home');
		await page.getByRole('tab', { name: 'Beginner' }).click();
		await expect(cards(page)).toHaveText([/Lesson b1/]);
		await page.goto('/lesson/tatoeba_fr_beginner_part1');
		await expect(page.locator('article')).toContainText('Salut 1.');
	});

	test('the playlist says "2 Lessons" (Flutter says Videos for every playlist; the web says Lessons for text)', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		await page.goto('/lesson/tatoeba_fr_beginner_part1');
		await expect(page.getByTestId('playlist-count')).toHaveText('2 Lessons');
		await expect(page.getByText('Videos', { exact: false })).toHaveCount(0);
	});

	test('a guest with native language es sees the Tatoeba translation of the sentence and no translator is asked', async ({ page }) => {
		const asked: string[] = [];
		for (const host of ['https://translate.googleapis.com/**', 'https://api.mymemory.translated.net/**']) {
			await page.route(host, (r) => {
				asked.push(r.request().url());
				return r.fulfill({ json: {} });
			});
		}
		await page.route('**/functions/v1/**', (r) => (r.request().postData()?.includes('translate') ? (asked.push(r.request().url()), r.fulfill({ json: {} })) : r.fallback()));
		await page.route('**/tatoeba/playlists/es_fr.json', (r) => r.fulfill({ json: { beginner: [['Salut.', 'Hola.'], ['Merci.', 'Gracias.']], intermediate: [], advanced: [] } }));
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => {
			localStorage.setItem('fluly_web.native_language', 'es');
			localStorage.setItem('fluly_web.sentence_mode', '1');
		});
		await page.goto('/lesson/tatoeba_fr_beginner_part1');
		await ready(page);
		const panel = page.getByTestId('sentence-translation');
		await panel.getByTestId('sentence-tr-toggle').click();
		await expect(panel.getByTestId('sentence-tr-mymemory')).toHaveText('Hola.');
		await expect(panel.getByTestId('sentence-tr-google')).toHaveCount(0);
		await page.getByRole('button', { name: 'Next sentence' }).click();
		await panel.getByTestId('sentence-tr-toggle').click();
		await expect(panel.getByTestId('sentence-tr-mymemory')).toHaveText('Gracias.');
		expect(asked).toEqual([]);
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${scheme} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});

	test('a sentence with no Tatoeba translation falls back to the translators', async ({ page }) => {
		await mock(page, { beginner: [['Salut.', 'Hello there.'], ['Merci.', '']], intermediate: [], advanced: [] });
		await mockTranslationRoutes(page);
		await page.route('https://api.mymemory.translated.net/**', (r) => r.fulfill({ json: { responseData: { translatedText: 'mm says' } } }));
		await seedFake(page, signedIn);
		await page.addInitScript(() => localStorage.setItem('fluly_web.sentence_mode', '1'));
		await page.goto('/lesson/tatoeba_fr_beginner_part1');
		await ready(page);
		await page.getByTestId('sentence-tr-toggle').click();
		await expect(page.getByTestId('sentence-tr-mymemory')).toHaveText('Hello there.');
		await expect(page.getByTestId('sentence-tr-google')).toHaveCount(0);
		await page.getByRole('button', { name: 'Next sentence' }).click();
		await page.getByTestId('sentence-tr-toggle').click();
		await expect(page.getByTestId('sentence-tr-google')).toHaveText('google');
	});

	test('a pair with no file leaves the tabs as they are', async ({ page }) => {
		await mock(page, null);
		await seedFake(page, signedIn);
		await page.goto('/home');
		await page.getByRole('tab', { name: 'Beginner' }).click();
		await expect(cards(page)).toHaveText([/Lesson b1/]);
	});

	test('the text card has no accessibility violations in light and dark', async ({ page }) => {
		await mock(page);
		await seedFake(page, signedIn);
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			await page.goto('/home');
			await page.getByRole('tab', { name: 'Beginner' }).click();
			await expect(cards(page).first().getByTestId('card-preview')).toBeVisible();
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${scheme} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});
});
