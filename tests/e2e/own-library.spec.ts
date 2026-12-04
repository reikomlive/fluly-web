import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const mk = (id: string, owner: string) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner, imageUrl: null, difficulty: 'A1', genre: 'general', seriesId: null, seriesTitle: null,
	seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none'
});
async function mockCatalog(page: Page) {
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 1, pageSize: 50, sections: { guided: { count: 1, pages: 1 } } } }));
	await page.route('**/catalog/cards/fr/guided/1.json', (r) => r.fulfill({ json: [mk('course_1', 'system_course')] }));
}
const own = (id: string, over: Record<string, unknown> = {}) => ({
	id, userId: 'u1', title: `Mine ${id}`, language: 'fr', type: 'text', content: 'Le chat dort. Il fait beau.', sentences: ['Le chat dort.', 'Il fait beau.'],
	createdAt: '2026-02-01T00:00:00.000Z', isFavorite: false, isLocal: false, isPublic: false, ...over
});

test.describe('My Library: own lessons', () => {
	test('shows only Imported, Saved Stories and Favorite Videos for this language: no catalog lessons', async ({ page }) => {
		await mockCatalog(page);
		await seedFake(page, {
			sessionUid: 'u1',
			users: { u1: { email: 'a@b.c', profile } },
			userLessons: {
				imp: own('imp'),
				story: own('story', { type: 'ai_story', createdAt: '2026-03-01T00:00:00.000Z' }),
				fav: own('fav', { isFavorite: true }),
				vid: own('vid', { type: 'video', videoUrl: 'https://youtu.be/abcdefghijk', isFavorite: true }),
				other: own('other', { language: 'es' }),
				theirs: own('theirs', { userId: 'u2' })
			}
		});
		await page.goto('/library');
		const imported = page.getByTestId('own-imported');
		await expect(imported.getByTestId('lesson-card')).toHaveText(/Mine imp/);
		await expect(page.getByTestId('own-stories').getByTestId('lesson-card')).toHaveText([/Mine story/, /Mine fav/]);
		await expect(page.getByTestId('own-videos').getByTestId('lesson-card')).toHaveText(/Mine vid/);
		await expect(page.getByText('Mine other')).toHaveCount(0);
		await expect(page.getByText('Mine theirs')).toHaveCount(0);
		await expect(page.getByText('Lesson course_1')).toHaveCount(0); // discovery is on Home, not in the Library
		await expect(page.getByTestId('type-guided')).toHaveCount(0);
		const a11y = await new AxeBuilder({ page }).analyze();
		expect(a11y.violations).toEqual([]);
	});

	test('more than 100 own lessons of the language are all listed: the lessons are read page by page, not cut at one page', async ({ page }) => {
		await mockCatalog(page);
		const userLessons: Record<string, unknown> = {};
		for (let i = 0; i < 130; i++) userLessons[`n${i}`] = own(`n${i}`, { createdAt: new Date(Date.UTC(2026, 1, 1, 0, i)).toISOString() });
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, userLessons });
		await page.goto('/library');
		await expect(page.getByTestId('own-imported').getByTestId('lesson-card')).toHaveCount(130);
		await expect(page.getByTestId('own-imported').getByTestId('lesson-card').first()).toHaveText(/Mine n129/); // newest first
		const reads = await page.evaluate(() => (window as any).__flulyFake.pageReads.filter((r: { list: string }) => r.list === 'ownLessons').map((r: { from: number }) => r.from));
		expect(reads).toEqual([0, 100]);
	});

	test('an AI story made on the web is listed, and opens in the reader from its Firestore document', async ({ page }) => {
		await mockCatalog(page);
		await page.route('**/documents/lessons/web_story*', (r) =>
			r.fulfill({
				json: {
					name: 'web_story',
					fields: {
						title: { stringValue: 'Mon histoire' }, language: { stringValue: 'fr' }, type: { stringValue: 'ai_story' }, userId: { stringValue: 'u1' },
						content: { stringValue: 'Le chat dort. Il fait beau.' }, sentences: { arrayValue: { values: [{ stringValue: 'Le chat dort.' }, { stringValue: 'Il fait beau.' }] } },
						isPublic: { booleanValue: false }
					}
				}
			})
		);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, userLessons: { web_story: own('web_story', { type: 'ai_story', title: 'Mon histoire' }) } });
		await page.goto('/library');
		await page.getByTestId('own-stories').getByTestId('lesson-card').click();
		await expect(page).toHaveURL(/\/lesson\/web_story$/);
		await expect(page.getByRole('heading', { name: 'Mon histoire' })).toBeVisible();
		await expect(page.getByText('Le chat dort.').first()).toBeVisible();
	});

	test('a failed read shows a message and no empty state', async ({ page }) => {
		await mockCatalog(page);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, ownLessonsFail: true });
		await page.goto('/library');
		await expect(page.getByTestId('own-failed')).toBeVisible();
		await expect(page.getByTestId('library-empty')).toHaveCount(0);
	});

	test('guests get a sign-in card that opens the sign-in dialog', async ({ page }) => {
		await mockCatalog(page);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/library');
		await expect(page.getByTestId('library-guest')).toContainText('To see your library you have to login');
		await expect(page.getByTestId('own-library')).toHaveCount(0);
		await page.getByTestId('library-signin').click();
		await expect(page.getByRole('dialog')).toBeVisible();
	});

	test('no sideways overflow at 360px', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 740 });
		await mockCatalog(page);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, userLessons: { a: own('a', { title: 'A very long lesson title that keeps going and going and going' }) } });
		await page.goto('/library');
		await expect(page.getByTestId('own-imported')).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	});

	test('nothing saved: "Library is empty" with a way to discover lessons on Home', async ({ page }) => {
		await mockCatalog(page);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.goto('/library');
		await expect(page.getByTestId('library-empty')).toContainText('Library is empty');
		await expect(page.getByText('Lesson course_1')).toHaveCount(0);
		await page.getByTestId('library-discover').click();
		await expect(page).toHaveURL(/\/home$/);
	});

	test('a playlist alone is enough: no empty state', async ({ page }) => {
		await mockCatalog(page);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, playlists: { u1: [{ id: 'p1', language: 'fr', name: 'My French' }] } });
		await page.goto('/library');
		await expect(page.getByTestId('playlists')).toContainText('My French');
		await expect(page.getByTestId('library-empty')).toHaveCount(0);
	});
});
