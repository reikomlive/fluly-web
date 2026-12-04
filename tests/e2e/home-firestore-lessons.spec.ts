import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

// The cards the build writes for a language whose only lessons come from Firestore (data/firestore-lessons): the "Guided Lessons" card of a
// level, a generated lesson that is not bundled. The Home lists it from the catalog cards; opening it reads the lesson from Firestore.
const generated = {
	id: 'gen_public', title: 'Bonjour le monde', language: 'fr', type: 'text', owner: 'system_generated', imageUrl: null, difficulty: 'A1', genre: 'daily_life',
	seriesId: 'system_generated_A1', seriesTitle: 'Guided Lessons · A1', seriesIndex: 1, tags: [], durationSeconds: null, createdAt: '2026-05-13T12:31:22.463Z',
	createdAtKind: 'string', mediaKind: 'none'
};
const profile = { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };

async function mockFirestoreOnlyLanguage(page: Page) {
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 1, pageSize: 50, sections: { guided: { count: 1, pages: 1 } } } }));
	for (const f of ['pool', 'all']) await page.route(`**/catalog/cards/fr/${f}.json`, (r) => r.fulfill({ json: [generated] }));
	await page.route('**/catalog/cards/fr/all-words.json', (r) => r.fulfill({ json: {} }));
	await page.route('**/catalog/cards/fr/guided/head.json', (r) => r.fulfill({ json: [generated] }));
	await page.route(/\/catalog\/cards\/fr\/\w+\/\d+\.json$/, (r) => r.fulfill({ json: [generated] }));
	await page.route('**/catalog/series/fr/**', (r) => r.fulfill({ json: [generated] }));
}

test.describe('Home: lessons that come from Firestore', () => {
	test('a Firestore lesson is on the Home and opens (its text is read from Firestore, not bundled)', async ({ page }) => {
		await mockFirestoreOnlyLanguage(page);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/home');
		const tile = page.getByTestId('row-guided').getByTestId('lesson-card').filter({ hasText: 'Bonjour le monde' });
		await expect(tile).toHaveCount(1);
		await expect(tile).toHaveAttribute('href', /\/lesson\/gen_public/);
		await tile.click();
		await expect(page).toHaveURL(/\/lesson\/gen_public/);
		await expect(page.locator('p[data-i="0"]')).toHaveText('Bonjour le monde.');
	});
});
