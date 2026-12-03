import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const own = (id: string, over: Record<string, unknown> = {}) => ({
	id, userId: 'u1', title: `Mine ${id}`, language: 'fr', type: 'text', content: 'Le chat dort. Il fait beau.', sentences: ['Le chat dort.', 'Il fait beau.'],
	createdAt: '2026-02-01T00:00:00.000Z', isFavorite: false, isLocal: false, isPublic: false, ...over
});
const course = { id: 'course_1', title: 'Course one', language: 'fr', type: 'text', owner: 'system_course', imageUrl: null, difficulty: 'A1', genre: 'general', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none' };
test.beforeEach(async ({ page }) => {
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 1, pageSize: 50, sections: { guided: { count: 1, pages: 1 } } } }));
	await page.route('**/catalog/cards/fr/guided/1.json', (r) => r.fulfill({ json: [course] }));
});
const signedIn = (extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, ...extra });
const menuOf = (page: Page, title: string) => page.getByRole('button', { name: `Options for ${title}` });

test.describe('lesson options menu', () => {
	test('the owner sees Publish, Favorite, Playlist, Share and Delete; focus returns to the button when it closes', async ({ page }) => {
		await seedFake(page, signedIn({ userLessons: { a: own('a') } }));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		const dlg = page.getByTestId('lesson-options');
		await expect(dlg.getByRole('button')).toHaveText(['Publish', 'Favorite', 'Playlist', 'Share', 'Delete']);
		await page.keyboard.press('Escape');
		await expect(dlg).toHaveCount(0);
		await expect(menuOf(page, 'Mine a')).toBeFocused();
	});

	test('Favorite moves the lesson into Saved Stories and writes isFavorite only; Unfavorite moves it back', async ({ page }) => {
		await seedFake(page, signedIn({ userLessons: { a: own('a') } }));
		await page.goto('/library');
		await expect(page.getByTestId('own-imported')).toContainText('Mine a');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-favorite').click();
		await expect(page.getByTestId('own-stories')).toContainText('Mine a');
		await expect(page.getByTestId('own-imported')).toHaveCount(0);
		expect((await fake(page)).lessonWrites).toEqual([{ op: 'update', id: 'a', fields: { isFavorite: true } }]);
		await menuOf(page, 'Mine a').click();
		await expect(page.getByTestId('opt-favorite')).toHaveText('Unfavorite');
		await page.getByTestId('opt-favorite').click();
		await expect(page.getByTestId('own-imported')).toContainText('Mine a');
	});

	test('Publish asks first and says no copyrighted content; Unpublish is immediate; both write isPublic', async ({ page }) => {
		await seedFake(page, signedIn({ userLessons: { a: own('a') } }));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-publish').click();
		await expect(page.getByTestId('lesson-options')).toContainText('Strictly NO copyrighted content allowed.');
		await page.getByTestId('publish-confirm').click();
		await expect(page.getByTestId('toast')).toHaveText('Published to Community!');
		await menuOf(page, 'Mine a').click();
		await expect(page.getByTestId('opt-publish')).toHaveText('Unpublish');
		await page.getByTestId('opt-publish').click();
		await expect(page.getByTestId('toast')).toHaveText('Lesson is now Private.');
		expect((await fake(page)).lessonWrites).toEqual([
			{ op: 'update', id: 'a', fields: { isPublic: true } },
			{ op: 'update', id: 'a', fields: { isPublic: false } }
		]);
	});

	test('a local video cannot be published', async ({ page }) => {
		await seedFake(page, signedIn({ userLessons: { v: own('v', { type: 'video', videoUrl: 'blob:x', isLocal: true }) } }));
		await page.goto('/library');
		await menuOf(page, 'Mine v').click();
		await page.getByTestId('opt-publish').click();
		await expect(page.getByTestId('toast')).toHaveText('Cannot share local videos.');
		expect((await fake(page)).lessonWrites).toEqual([]);
	});

	test('Delete asks first (permanent for a lesson I made) and removes only that lesson', async ({ page }) => {
		await seedFake(page, signedIn({ userLessons: { a: own('a'), b: own('b') } }));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-delete').click();
		await expect(page.getByTestId('lesson-options')).toContainText('This will permanently delete this lesson.');
		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect(page.getByTestId('own-imported').getByTestId('lesson-card')).toHaveCount(2);
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-delete').click();
		await page.getByTestId('delete-confirm').click();
		await expect(page.getByTestId('own-imported').getByTestId('lesson-card')).toHaveText([/Mine b/]);
		await expect(page.getByTestId('toast')).toHaveText('Lesson deleted.');
		expect((await fake(page)).lessonWrites).toEqual([{ op: 'delete', id: 'a' }]);
	});

	test('a saved copy asks "Remove this from your library?"', async ({ page }) => {
		await seedFake(page, signedIn({ userLessons: { c: own('c', { isFavorite: true, originalAuthorId: 'someone' }) } }));
		await page.goto('/library');
		await menuOf(page, 'Mine c').click();
		await page.getByTestId('opt-delete').click();
		await expect(page.getByTestId('lesson-options')).toContainText('Remove this from your library?');
	});

	test('a refused write shows a message and changes nothing on the page', async ({ page }) => {
		await seedFake(page, signedIn({ userLessons: { a: own('a') }, lessonWritesFail: true }));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-favorite').click();
		await expect(page.getByTestId('opt-message')).toContainText('That did not work');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('own-imported')).toContainText('Mine a');
	});

	test('Add to playlist: pick an existing one (arrayUnion), see which already hold it, or create a new one', async ({ page }) => {
		await seedFake(page, signedIn({
			userLessons: { a: own('a') },
			playlistDocs: { 'u1/p1': { name: 'Morning', language: 'fr', lessonIds: ['x'] }, 'u1/p2': { name: 'Done', language: 'fr', lessonIds: ['a'] }, 'u1/p3': { name: 'Espanol', language: 'es', lessonIds: [] } }
		}));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-playlist').click();
		const items = page.getByTestId('pick-playlist');
		await expect(items).toHaveCount(2);
		await expect(items.nth(1)).toContainText('Done');
		await items.nth(1).click({ force: true }); // aria-disabled: announced as unavailable, but it still explains itself
		await expect(page.getByTestId('opt-message')).toHaveText('Already in this playlist');
		await items.nth(0).click();
		await expect(page.getByTestId('toast')).toHaveText('Added to Morning');
		expect((await fake(page)).playlistWrites).toEqual([{ op: 'add', uid: 'u1', playlistId: 'p1', lessonId: 'a' }]);
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-playlist').click();
		await page.getByTestId('new-playlist-name').fill('  Weekend  ');
		await page.getByTestId('new-playlist-add').click();
		await expect(page.getByTestId('toast')).toHaveText('Created playlist Weekend');
		await expect(page.getByTestId('playlists')).toContainText('Weekend');
		expect((await fake(page)).playlistWrites.at(-1)).toMatchObject({ op: 'create', name: 'Weekend', lessonId: 'a' });
	});

	test('with no playlists the picker says so', async ({ page }) => {
		await seedFake(page, signedIn({ userLessons: { a: own('a') } }));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-playlist').click();
		await expect(page.getByTestId('no-playlists')).toHaveText('No playlists for this language yet.');
		await expect(page.getByTestId('new-playlist-add')).toBeDisabled();
	});

	test('Share uses the share sheet when there is one, with the lesson link', async ({ page }) => {
		await page.addInitScript(() => {
			(window as any).__shared = null;
			navigator.share = async (d) => void ((window as any).__shared = d);
		});
		await seedFake(page, signedIn({ userLessons: { a: own('a') } }));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-share').click();
		await expect(page.getByTestId('lesson-options')).toHaveCount(0);
		expect(await page.evaluate(() => (window as any).__shared)).toMatchObject({ title: 'Mine a', url: 'https://fluly.io/lesson/a' });
	});

	test('Share copies the link when the browser has no share sheet', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }));
		await seedFake(page, signedIn({ userLessons: { a: own('a') } }));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-share').click();
		await expect(page.getByTestId('toast')).toHaveText('Link copied!');
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://fluly.io/lesson/a');
	});

	test('a bundled lesson is Save & Copy: it fetches the lesson and saves a favourite copy', async ({ page }) => {
		await page.route('**/catalog/lessons/course_1.json', (r) =>
			r.fulfill({ json: { id: 'course_1', title: 'Course one', language: 'fr', lang: 'fr', dir: 'ltr', type: 'text', difficulty: 'A1', genre: 'general', seriesTitle: null, imageUrl: null, mediaUrl: null, mediaKind: 'none', chunks: ['Bonjour.'], starts: null, ends: null, durationSeconds: null, description: '' } })
		);
		await seedFake(page, signedIn());
		await page.goto('/home/browse');
		await menuOf(page, 'Course one').click();
		await expect(page.getByTestId('lesson-options').getByRole('button')).toHaveText(['Save & Copy', 'Playlist', 'Share']);
		await page.getByTestId('opt-favorite').click();
		await expect(page.getByTestId('toast')).toHaveText('Saved to your library.');
		expect((await fake(page)).communityLog).toEqual([{ op: 'saveLessonToLibrary', args: { id: undefined, uid: 'u1', favorite: true } }]);
	});

	test('guests only get Share', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/home/browse');
		await menuOf(page, 'Course one').click();
		await expect(page.getByTestId('lesson-options').getByRole('button')).toHaveText(['Share']);
	});

	test('axe is clean with the menu and the playlist picker open; nothing overflows at 360px', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 740 });
		await seedFake(page, signedIn({ userLessons: { a: own('a') }, playlistDocs: { 'u1/p1': { name: 'Morning', language: 'fr', lessonIds: [] } } }));
		await page.goto('/library');
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		await menuOf(page, 'Mine a').click();
		await page.waitForTimeout(500);
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		await page.getByTestId('opt-playlist').click();
		await expect(page.getByTestId('pick-playlist')).toHaveCount(1);
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
	});
});
