import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const ts = (secAgo: number) => ({ seconds: Math.floor(Date.now() / 1000) - secAgo, nanoseconds: 0 });
const note = (id: string, o: Record<string, unknown>) => ({ id, data: { type: 'liked', title: 'New Like', message: 'liked your post', isRead: false, timestamp: ts(60), data: { senderId: 'bea', senderName: 'Bea', postId: 'p1' }, ...o } });
const seed = (notifications: Array<{ id: string; data: Record<string, unknown> }> = [], extra: Record<string, unknown> = {}) => ({
	sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, chats: [], chatMessages: {}, notifications: { u1: notifications }, ...extra
});
const mixed = [
	note('a1', { timestamp: ts(60) }),
	note('a2', { type: 'newFollower', message: 'started following you', timestamp: ts(3600), data: { senderId: 'cy', senderName: 'Cy' } }),
	note('a3', { type: 'commented', message: 'commented: "Nice"', isRead: true, timestamp: ts(86400 * 3), data: { senderId: 'dee', senderName: 'Dee', postId: 'p2' } }),
	note('s1', { type: 'milestone', title: '500 words', message: 'You reached 500 words', timestamp: ts(7200), actionUrl: '/progress', data: {} }),
	note('s2', { type: 'tip', title: 'A tip', message: 'Try reading daily', isRead: true, timestamp: ts(86400 * 9), data: {} }),
	note('m1', { type: 'message', title: 'Bob', message: 'hi', data: { chatId: 'bob_u1', senderId: 'bob' } })
];

test.describe('Inbox tiles', () => {
	test('Activity and System tiles sit above the conversations with unread badges and the latest preview', async ({ page }) => {
		await seedFake(page, seed(mixed));
		await page.goto('/inbox');
		await expect(page.getByTestId('notif-activity-badge')).toContainText('2');
		await expect(page.getByTestId('notif-system-badge')).toContainText('1');
		await expect(page.getByTestId('notif-activity-preview')).toHaveText('Bea liked your post');
		await expect(page.getByTestId('notif-system-preview')).toHaveText('1 new update');
		await expect(page.getByTestId('notif-activity')).toHaveAttribute('href', '/notifications/activity');
		await expect(page.getByTestId('notif-system')).toHaveAttribute('href', '/notifications/system');
		// chats are in neither group: the message notification is not counted
		const q = (await fake(page)).notificationQueries as Array<{ types: string[] }>;
		expect(q.every((x) => !x.types.includes('message'))).toBe(true);
	});

	test('with nothing new: no badge, "No activity yet" and "No new updates"', async ({ page }) => {
		await seedFake(page, seed([]));
		await page.goto('/inbox');
		await expect(page.getByTestId('notif-activity-preview')).toHaveText('No activity yet');
		await expect(page.getByTestId('notif-system-preview')).toHaveText('No new updates');
		await expect(page.getByTestId('notif-activity-badge')).toHaveCount(0);
	});

	test('read activity still previews, and a failed read says so', async ({ page }) => {
		await seedFake(page, seed([note('a3', { isRead: true, message: 'liked it', data: { senderName: 'Dee' } })]));
		await page.goto('/inbox');
		await expect(page.getByTestId('notif-activity-preview')).toHaveText('Dee liked it');
		await expect(page.getByTestId('notif-activity-badge')).toHaveCount(0);
		await seedFake(page, seed([], { notificationsFail: true }));
		await page.goto('/inbox');
		await expect(page.getByTestId('notif-activity-preview')).toHaveText('Could not load activity.');
	});

	test('the count shows 99+ above 99 and 2 new updates in the plural', async ({ page }) => {
		const many = Array.from({ length: 120 }, (_, i) => note(`x${i}`, { type: 'tip', timestamp: ts(i + 1), data: {} }));
		await seedFake(page, seed(many));
		await page.goto('/inbox');
		await expect(page.getByTestId('notif-system-badge')).toContainText('99+');
		await expect(page.getByTestId('notif-system-preview')).toHaveText('99+ new updates');
	});

	test('the Inbox tab shows a dot for unread notifications when no chat is unread, and the dot goes when they are read', async ({ page }) => {
		await seedFake(page, seed(mixed));
		await page.goto('/home');
		await expect(page.getByTestId('tab-inbox-dot')).toBeVisible();
		await page.goto('/notifications/activity');
		await expect(page.getByTestId('notif-item')).toHaveCount(3);
		await page.getByTestId('tab-inbox').click();
		await expect(page.getByTestId('tab-inbox-dot')).toBeVisible(); // the System update is still unread
		await page.getByTestId('notif-system').click();
		await page.getByTestId('notif-item').first().click();
		await expect(page).toHaveURL(/\/progress$/);
		await expect(page.getByTestId('tab-inbox-dot')).toHaveCount(0);
	});
});

test.describe('Activity screen', () => {
	test('lists the last activity newest first, marks what is shown as read in one write, and leaves chats and system out', async ({ page }) => {
		await seedFake(page, seed(mixed));
		await page.goto('/notifications/activity');
		await expect(page.getByTestId('notif-title')).toHaveText('Activity');
		await expect(page.getByTestId('notif-item')).toHaveCount(3);
		expect(await page.getByTestId('notif-item').evaluateAll((els) => els.map((e) => e.getAttribute('data-type')))).toEqual(['liked', 'newFollower', 'commented']);
		await expect(page.getByTestId('notif-item').first()).toContainText('Bea liked your post');
		await expect(page.getByTestId('notif-item').nth(1)).toContainText('1h ago');
		await expect(page.getByTestId('notif-item').nth(2)).toContainText('3d ago');
		await expect.poll(async () => (await fake(page)).notificationReads).toEqual([{ uid: 'u1', ids: expect.arrayContaining(['a1', 'a2']) }]);
		expect((await fake(page)).notificationReads[0].ids).toHaveLength(2);
		await expect(page.getByTestId('notif-dot')).toHaveCount(0);
		const q = (await fake(page)).notificationQueries.find((x: any) => x.limit === 50);
		expect(q.types).toEqual(['newFollower', 'liked', 'mentioned', 'commented', 'correction']);
	});

	test('a new notification arrives and is marked read too; one failed write offers Retry', async ({ page }) => {
		await seedFake(page, seed([], { notificationWriteFail: true }));
		await page.goto('/notifications/activity');
		await expect(page.getByTestId('notif-empty')).toHaveText('Activity from people will show up here.');
		await page.evaluate(() => (window as any).__flulyFake.addNotification('u1', 'n9', { type: 'liked', message: 'liked your post', isRead: false, timestamp: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 }, data: { senderName: 'Zoe', postId: 'p9' } }));
		await expect(page.getByTestId('notif-item')).toHaveCount(1);
		await expect(page.getByTestId('notif-read-error')).toBeVisible();
		await expect(page.getByTestId('notif-retry')).toBeVisible();
	});

	test('tapping opens the post, the profile or the chat that the notification describes', async ({ page }) => {
		await seedFake(page, seed([...mixed.slice(0, 3), note('m2', { type: 'liked', message: 'no target', timestamp: ts(86400 * 5), data: { senderName: 'Q' } })], { forumPosts: {} }));
		await page.goto('/notifications/activity');
		await expect(page.getByTestId('notif-item').first()).toHaveAttribute('href', '/community/feed?post=p1');
		await expect(page.getByTestId('notif-item').nth(1)).toHaveAttribute('href', '/profile-details/cy');
		await expect(page.getByTestId('notif-item').nth(3)).not.toHaveAttribute('href', /.+/); // no post to open: only marks it read
		await page.getByTestId('notif-item').nth(1).click();
		await expect(page).toHaveURL(/\/profile-details\/cy$/);
	});

	test('a guest is asked to sign in; a refused list says so', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/notifications/activity');
		await expect(page.getByTestId('notif-guest')).toBeVisible();
		await seedFake(page, seed([], { notificationsFail: true }));
		await page.goto('/notifications/activity');
		await expect(page.getByTestId('notif-error')).toHaveText('Could not load activity.');
	});
});

test.describe('System screen', () => {
	test('lists system updates only, does not mark them read by looking, and marks one read when tapped', async ({ page }) => {
		await seedFake(page, seed(mixed));
		await page.goto('/notifications/system');
		await expect(page.getByTestId('notif-title')).toHaveText('Learning & app updates');
		await expect(page.getByTestId('notif-item')).toHaveCount(2);
		await expect(page.getByTestId('notif-item').first()).toContainText('500 words');
		await expect(page.getByTestId('notif-item').first()).toHaveAttribute('data-unread', 'true');
		expect((await fake(page)).notificationReads).toEqual([]);
		await page.getByTestId('notif-item').first().click();
		await expect(page).toHaveURL(/\/progress$/);
		expect((await fake(page)).notificationReads).toEqual([{ uid: 'u1', ids: ['s1'] }]);
	});

	test('a notification with nowhere to go is a button that only marks it read; an empty list says so', async ({ page }) => {
		await seedFake(page, seed([note('s2', { type: 'tip', title: 'A tip', message: 'Try reading daily', data: {} })]));
		await page.goto('/notifications/system');
		await page.getByTestId('notif-item').click();
		await expect(page).toHaveURL(/\/notifications\/system$/);
		await expect(page.getByTestId('notif-item')).toHaveAttribute('data-unread', 'false');
		await seedFake(page, seed([]));
		await page.goto('/notifications/system');
		await expect(page.getByTestId('notif-empty')).toHaveText('No system updates yet.');
	});
});

test.describe('accessibility and phones', () => {
	test('axe is clean on the tiles and both screens, and nothing overflows at 360px', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await page.setViewportSize({ width: 360, height: 740 });
		const long = note('long', { message: 'commented: "' + 'a very long unbroken comment '.repeat(12) + '"', data: { senderName: 'A person with a really very long display name indeed', senderId: 's', postId: 'p' } });
		await seedFake(page, seed([...mixed, long]));
		for (const url of ['/inbox', '/notifications/activity', '/notifications/system']) {
			await page.goto(url);
			await expect(page.getByTestId(url === '/inbox' ? 'notif-tiles' : 'notif-list')).toBeVisible();
			await page.waitForTimeout(300);
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${url} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${url} overflows`).toBe(true);
		}
	});
});
