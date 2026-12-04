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
		await expect(dlg.getByRole('button')).toHaveText(['AI Rewrite Pro', 'Publish', 'Favorite', 'Playlist', 'Share', 'Delete']);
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

	const chatDoc = (other: string, name: string, secAgo: number) => ({ id: ['u1', other].sort().join('_'), data: { participants: ['u1', other], lastMessage: 'Salut', lastMessageTime: { seconds: Math.floor(Date.now() / 1000) - secAgo, nanoseconds: 0 }, lastSenderId: other, isRead: true, unreadCount: 0, participantData: { u1: { name: 'Ana', photo: null }, [other]: { name, photo: null } } } });
	const chats = [chatDoc('bob', 'Bob Lee', 60), chatDoc('cat', 'Cat Ross', 600), chatDoc('blocked1', 'Blocked One', 900)];

	test('Share lists recent chats (not blocked people); one tap sends the lesson text, says Sent to, closes and returns focus', async ({ page }) => {
		await seedFake(page, signedIn({ userLessons: { a: own('a') }, chats, users: { u1: { email: 'a@b.c', profile: { ...profile, doc: { blockedUsers: ['blocked1'] } } } } }));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-share').click();
		const dlg = page.getByTestId('lesson-options');
		await expect(dlg.getByRole('heading', { name: 'Share' })).toBeVisible();
		await expect(page.getByTestId('share-target')).toHaveText(['Bob Lee', 'Cat Ross']);
		await page.getByTestId('share-target').filter({ hasText: 'Cat Ross' }).click();
		await expect(page.getByTestId('toast')).toHaveText('Sent to Cat Ross');
		await expect(dlg).toHaveCount(0);
		await expect(menuOf(page, 'Mine a')).toBeFocused();
		const sent = (await fake(page)).chatLog.filter((x: any) => x.op === 'sendChatMessage');
		expect(sent).toHaveLength(1);
		expect(sent[0].args).toMatchObject({ chatId: 'cat_u1', senderId: 'u1', text: 'Check out this lesson: Mine a\n\nhttps://fluly.io/lesson/a' });
	});

	test('Share with no conversations says so; the system share and Copy Link stay available', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.addInitScript(() => {
			(window as any).__shared = null;
			navigator.share = async (d) => void ((window as any).__shared = d);
		});
		await seedFake(page, signedIn({ userLessons: { a: own('a') } }));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-share').click();
		await expect(page.getByTestId('share-none')).toHaveText('No conversations yet.');
		await page.getByTestId('share-copy').click();
		await expect(page.getByTestId('share-note')).toHaveText('Link copied!');
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://fluly.io/lesson/a');
		await page.getByTestId('share-out').click();
		await expect(page.getByTestId('lesson-options')).toHaveCount(0);
		expect(await page.evaluate(() => (window as any).__shared)).toMatchObject({ title: 'Mine a', text: 'Check out this lesson: Mine a\n\nhttps://fluly.io/lesson/a' });
	});

	test('the Share sheet has no accessibility violations', async ({ page }) => {
		await seedFake(page, signedIn({ userLessons: { a: own('a') }, chats }));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-share').click();
		await expect(page.getByTestId('share-target')).toHaveCount(3);
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});

	test('a bundled lesson is Save & Copy: the copy has every field of the whole lesson (series, source, originality, metadata, text and transcript), as a favourite of the person', async ({ page }) => {
		const full = {
			id: 'course_1', userId: 'system_course', title: 'Course one', language: 'fr', content: 'Bonjour. Salut.', sentences: ['Bonjour.', 'Salut.'],
			transcript: [{ text: 'Bonjour.', start: 0, end: 2 }, { text: 'Salut.', start: 2, end: 4 }], createdAt: '2026-01-01T00:00:00.000Z', progress: 0,
			imageUrl: 'https://img/x.jpg', isFavorite: false, type: 'audio', originality: 'original', difficulty: 'A1', genre: 'travel', source: 'system',
			originalAuthorId: null, isPublic: false, isPublished: true, tags: ['a', 'b'], likes: 3, views: 9, commentCount: 1,
			metadata: { contentType: 'podcast_episode', durationSeconds: 4, feedUrl: 'https://feed', publisher: 'Radio' }, seriesId: 'pod_series', seriesTitle: 'Serie', seriesIndex: 2,
			videoUrl: 'https://a/b.mp3', subtitleUrl: null, isLocal: false
		};
		await page.route('**/catalog/copy/course_1.json', (r) => r.fulfill({ json: full }));
		await seedFake(page, signedIn());
		await page.goto('/home/browse');
		await menuOf(page, 'Course one').click();
		await expect(page.getByTestId('lesson-options').getByRole('button')).toHaveText(['AI Rewrite Pro', 'Save & Copy', 'Playlist', 'Share']);
		await page.getByTestId('opt-favorite').click();
		await expect(page.getByTestId('toast')).toHaveText('Saved to your library.');
		expect((await fake(page)).communityLog).toEqual([{ op: 'saveLessonToLibrary', args: { id: 'course_1', uid: 'u1', favorite: true } }]);
		const copy = await page.evaluate(() => Object.values((window as any).__flulyFakeSeed.userLessons)[0] as Record<string, unknown>);
		const { createdAt, ...rest } = full;
		expect(createdAt).toBeTruthy();
		expect(copy).toMatchObject({ ...rest, id: 'copy_1', userId: 'u1', originalAuthorId: 'system_course', isFavorite: true, isPublic: false, isLocal: false, progress: 0 });
		expect(Object.keys(copy).sort()).toEqual(expect.arrayContaining(Object.keys(full).sort()));
	});

	test('guests only get Share', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/home/browse');
		await menuOf(page, 'Course one').click();
		await expect(page.getByTestId('lesson-options').getByRole('button')).toHaveText(['AI Rewrite Pro', 'Share']);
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
