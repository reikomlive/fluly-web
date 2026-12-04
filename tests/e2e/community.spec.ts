import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const ts = (secAgo: number) => ({ seconds: Math.floor(Date.now() / 1000) - secAgo, nanoseconds: 0 });
const lesson = (id: string, title: string, extra: object = {}) => ({ id, data: { title, language: 'fr', type: 'text', content: 'Bonjour.', sentences: ['Bonjour.'], isPublic: true, userId: 'author1', likes: 4, commentCount: 2, difficulty: 'A1', createdAt: ts(100), ...extra } });
const post = (id: string, content: string, authorId = 'other1', extra: object = {}) => ({ id, data: { authorId, authorName: `Author ${authorId}`, content, language: 'fr', likes: 1, commentCount: 0, createdAt: ts(300), tags: [], ...extra } });
const seed = (extra: Record<string, unknown> = {}, doc: Record<string, unknown> = {}) => ({
	sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, doc } } },
	communityLessons: { fr: [lesson('l1', 'Le chat'), lesson('l2', 'Le chien')] },
	forumPosts: { fr: [post('p1', 'How do you say cat?'), post('p2', 'Blocked content', 'bad1'), post('mine', 'My own question', 'u1')] },
	...extra
});

test.describe('/community/feed', () => {
	test('shared lessons and discussions of my language; blocked authors are hidden', async ({ page }) => {
		await seedFake(page, seed({}, { blockedUsers: ['bad1'] }));
		await page.goto('/community/feed');
		await expect(page.getByTestId('cm-lesson')).toHaveCount(2);
		await expect(page.getByTestId('cm-lesson').first().locator('.title')).toHaveText('Le chat');
		await page.getByTestId('cm-tab-forum').click();
		await expect(page.getByTestId('cm-post')).toHaveCount(2);
		await expect(page.locator('main')).not.toContainText('Blocked content');
	});

	test('like toggles through the backend batch; a refused write is reported, not shown as liked', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/community/feed');
		const like = page.getByTestId('cm-lesson-like').first();
		await like.click();
		await expect(like).toHaveText('Liked');
		await like.click();
		await expect(like).toHaveText('Like');
		expect((await fake(page)).communityLog.filter((x: any) => x.op === 'toggleLike')).toEqual([
			{ op: 'toggleLike', args: { collection: 'lessons', docId: 'l1', uid: 'u1' } },
			{ op: 'toggleLike', args: { collection: 'lessons', docId: 'l1', uid: 'u1' } }
		]);
	});

	test('RULES: liking someone else\'s content is refused by the real rules, so the page says so', async ({ page }) => {
		await seedFake(page, seed({ communityWritesFail: true }));
		await page.goto('/community/feed');
		await page.getByTestId('cm-lesson-like').first().click();
		await expect(page.getByTestId('cm-message')).toContainText('Could not update the like');
		await expect(page.getByTestId('cm-lesson-like').first()).toHaveText('Like');
	});

	test('save to library once, then "already in your library"; report a post with a reason', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/community/feed');
		await page.getByTestId('cm-lesson-save').first().click();
		await expect(page.getByTestId('cm-message')).toHaveText('Saved to your library.');
		await page.getByTestId('cm-lesson-save').first().click();
		await expect(page.getByTestId('cm-message')).toHaveText('Already in your library.');
		await page.getByTestId('cm-tab-forum').click();
		await page.getByTestId('cm-post-report').first().click();
		await page.getByTestId('cm-report-reason').fill('Spam');
		await page.getByTestId('cm-report-send').click();
		const log = (await fake(page)).communityLog.find((x: any) => x.op === 'reportContent');
		expect(log.args).toEqual({ reporterId: 'u1', contentId: 'p1', contentType: 'forum_post', reason: 'Spam', description: '' });
	});

	test('ask a question writes the ForumPost fields; the feed updates; my own post can be deleted', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/community/feed');
		await page.getByTestId('cm-ask').click();
		await page.getByTestId('cm-ask-text').fill('How do you say dog?');
		await page.getByTestId('cm-ask-post').click();
		await expect(page.getByTestId('cm-post').first()).toContainText('How do you say dog?');
		const w = (await fake(page)).communityLog.find((x: any) => x.op === 'createForumPost').args.data;
		expect(w).toMatchObject({ authorId: 'u1', authorName: 'Ana', content: 'How do you say dog?', language: 'fr', likes: 0, commentCount: 0, tags: [], imageUrls: [] });
		await page.getByTestId('cm-post-delete').first().click();
		await expect(page.getByTestId('cm-post')).toHaveCount(3); // p1, bad1 and mine again after the new post was deleted
	});

	test('a post opens at ?post=<id> with its comments; comments are added through the batch and appear live', async ({ page }) => {
		await seedFake(page, seed({ forumComments: { p1: [{ id: 'c1', data: { authorId: 'x', authorName: 'Xavier', authorPhoto: '', content: 'Chat!', createdAt: ts(60) } }] } }));
		await page.goto('/community/feed?post=p1');
		await expect(page.getByTestId('cm-detail-content')).toHaveText('How do you say cat?');
		await expect(page.getByTestId('cm-comment')).toHaveCount(1);
		await page.getByTestId('cm-comment-input').fill('Le chat');
		await page.getByTestId('cm-comment-send').click();
		await expect(page.getByTestId('cm-comment')).toHaveCount(2);
		const add = (await fake(page)).communityLog.find((x: any) => x.op === 'addForumComment').args;
		expect(add).toEqual({ postId: 'p1', c: { authorId: 'u1', authorName: 'Ana', authorPhoto: '', content: 'Le chat' } });
	});

	test('search runs the prefix query of the search delegate', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/community/feed');
		await page.getByTestId('cm-search').fill('Le ch');
		await page.getByTestId('cm-search-go').click();
		await expect(page.getByTestId('cm-lesson')).toHaveCount(2);
		await page.getByTestId('cm-search').fill('Le chi');
		await page.getByTestId('cm-search-go').click();
		await expect(page.getByTestId('cm-lesson')).toHaveCount(1);
	});

	test('guests can read, and are asked to sign in to like', async ({ page }) => {
		await seedFake(page, { ...seed(), sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/community/feed');
		await expect(page.getByTestId('cm-lesson')).toHaveCount(2);
		await page.getByTestId('cm-lesson-like').first().click();
		await expect(page.getByRole('dialog')).toBeVisible();
	});

	test('accessibility: axe finds no WCAG A/AA violations', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed());
		await page.goto('/community/feed');
		await page.getByTestId('cm-tab-forum').click();
		await expect(page.getByTestId('cm-post').first()).toBeVisible();
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('shared lesson views and comments', () => {
	test('opening a shared lesson counts one view; the lesson opens; a guest writes nothing', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/community/feed');
		await expect(page.getByTestId('cm-lesson-views').first()).toHaveText('0');
		await page.getByTestId('cm-lesson-open').first().click();
		await page.waitForURL('**/lesson/l1');
		expect((await fake(page)).communityLog.filter((x: any) => x.op === 'incrementLessonViews')).toEqual([{ op: 'incrementLessonViews', args: { lessonId: 'l1' } }]);
	});

	test('guests count no views (the rules need a signed-in person)', async ({ page }) => {
		await seedFake(page, { ...seed(), sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/community/feed');
		await page.getByTestId('cm-lesson-open').first().click();
		await page.waitForURL('**/lesson/l1');
		expect((await fake(page)).communityLog.filter((x: any) => x.op === 'incrementLessonViews')).toEqual([]);
	});

	test('the comments of a shared lesson: listed newest first, written with the counter, in the person\'s own name', async ({ page }) => {
		await seedFake(
			page,
			seed({ lessonComments: { l1: [{ id: 'a', data: { authorId: 'x', authorName: 'Old', text: 'older', createdAt: ts(500) } }, { id: 'b', data: { authorId: 'y', authorName: 'New', text: 'newer', createdAt: ts(50) } }] } })
		);
		await page.goto('/community/feed');
		await page.getByTestId('cm-lesson-comments-open').first().click();
		await expect(page.getByTestId('cm-lesson-detail-title')).toHaveText('Le chat');
		await expect(page.getByTestId('cm-lesson-comment')).toHaveCount(2);
		await expect(page.getByTestId('cm-lesson-comment').first()).toContainText('newer');
		await page.getByTestId('cm-lesson-comment-input').fill('Très bien');
		await page.getByTestId('cm-lesson-comment-send').click();
		await expect(page.getByTestId('cm-lesson-comment')).toHaveCount(3);
		await expect(page.getByTestId('cm-lesson-comment').first()).toContainText('Très bien');
		const log = (await fake(page)).communityLog.filter((x: any) => x.op === 'addLessonComment');
		expect(log).toEqual([{ op: 'addLessonComment', args: { lessonId: 'l1', c: { authorId: 'u1', authorName: 'Ana', authorPhoto: null, text: 'Très bien' } } }]);
		await expect(page.getByTestId('cm-lesson-detail-count')).toHaveText('3');
	});

	test('a refused comment is reported and nothing is shown as posted', async ({ page }) => {
		await seedFake(page, seed({ communityWritesFail: true }));
		await page.goto('/community/feed?lesson=l1');
		await page.getByTestId('cm-lesson-comment-input').fill('x');
		await page.getByTestId('cm-lesson-comment-send').click();
		await expect(page.getByTestId('cm-message')).toHaveText('We could not post your comment. Please try again.');
		await expect(page.getByTestId('cm-lesson-comment')).toHaveCount(0);
	});
});

test.describe('Round 6 polish: follow and share on the cards', () => {
	const chats = [{ id: 'cat_u1', data: { participants: ['u1', 'cat'], lastMessage: 'Salut', lastMessageTime: ts(600), lastSenderId: 'cat', isRead: true, unreadCount: 0, participantData: { u1: { name: 'Ana', photo: null }, cat: { name: 'Name cat', photo: null } } } }];

	test('a lesson card shows its author with an avatar and Follow; the follow is written like on /people and rolled back when refused', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/community/feed');
		const card = page.getByTestId('cm-lesson').first();
		await expect(card.getByTestId('cm-lesson-author')).toContainText('Community Author');
		await expect(card.getByTestId('cm-lesson-author').locator('.av')).toBeVisible();
		const follow = card.getByTestId('cm-follow');
		await expect(follow).toHaveText('Follow');
		await follow.click();
		await expect(follow).toHaveText('Following');
		await expect(follow).toHaveAttribute('aria-pressed', 'true');
		expect((await fake(page)).followWrites).toEqual([{ me: 'u1', target: 'author1', follow: true }]);
		await follow.click();
		await expect(follow).toHaveText('Follow');
	});

	test('a refused follow is said and not kept; my own post has no Follow button; forum posts follow their author', async ({ page }) => {
		await seedFake(page, seed({ followFail: true }));
		await page.goto('/community/feed');
		await page.getByTestId('cm-tab-forum').click();
		await expect(page.getByTestId('cm-post')).toHaveCount(3);
		await expect(page.getByTestId('cm-post').nth(2).getByTestId('cm-follow')).toHaveCount(0);
		const follow = page.getByTestId('cm-post').first().getByTestId('cm-follow');
		await follow.click();
		await expect(page.getByTestId('cm-message')).toContainText('Could not update follow');
		await expect(follow).toHaveText('Follow');
	});

	test('the share sheet sends Flutter\'s lesson text with the fluly.io link to a chat', async ({ page }) => {
		await seedFake(page, seed({ chats }));
		await page.goto('/community/feed');
		await page.getByTestId('cm-lesson-share').first().click();
		await expect(page.getByTestId('cm-share-dialog')).toBeVisible();
		await page.getByTestId('share-target').filter({ hasText: 'Name cat' }).click();
		const sent = (await fake(page)).chatLog.filter((x: any) => x.op === 'sendChatMessage');
		expect(sent).toHaveLength(1);
		expect(sent[0].args.text).toBe('\u{1F4D6} Le chat [A1]\n\u{1F30D} Language: French\n\nLink: https://fluly.io/lesson/l1');
	});

	test('axe is clean in light and dark with the new controls, and 360px does not overflow', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed({ chats }));
		await page.setViewportSize({ width: 360, height: 740 });
		await page.goto('/community/feed');
		await expect(page.getByTestId('cm-follow').first()).toBeVisible();
		await page.getByTestId('cm-follow').first().click();
		expect(await page.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.tagName + '.' + e.className).slice(0, 6))).toEqual([]);
		for (const theme of ['light', 'dark']) {
			await page.evaluate((th) => (document.documentElement.dataset.theme = th), theme);
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${theme} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});
});
