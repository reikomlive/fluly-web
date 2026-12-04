import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const ts = (secAgo: number) => ({ seconds: Math.floor(Date.now() / 1000) - secAgo, nanoseconds: 0 });
const chat = (a: string, b: string, o: Record<string, unknown> = {}) => ({ id: [a, b].sort().join('_'), data: { participants: [a, b], lastMessage: 'Salut', lastMessageTime: ts(600), lastSenderId: b, isRead: true, unreadCount: 0, participantData: { [a]: { name: 'Ana', photo: null }, [b]: { name: `Name ${b}`, photo: null } }, ...o } });
const msg = (id: string, sender: string, text: string, ago: number, read = true) => ({ id, data: { senderId: sender, text, createdAt: ts(ago), isRead: read } });
const seed = (extra: Record<string, unknown> = {}, doc: Record<string, unknown> = {}) => ({
	sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, doc } } },
	allUsers: { bob: { displayName: 'Bob', nativeLanguage: 'fr', email: 'bob@secret.example', blockedUsers: [] }, eve: { displayName: 'Eve', blockedUsers: ['u1'] } },
	chats: [chat('u1', 'bob', { lastSenderId: 'bob', isRead: false, unreadCount: 2, lastMessageTime: ts(60) }), chat('u1', 'cat'), chat('u1', 'blocked1')],
	chatMessages: { bob_u1: [msg('m1', 'bob', 'Bonjour', 300, false), msg('m2', 'bob', 'Ça va ?', 120, false)] },
	...extra
});
const chatId = 'bob_u1';

test.describe('/inbox', () => {
	test('avatars: the stored photo, initials without one, and the real photo when a chat saved my photo as theirs', async ({ page }) => {
		const mine = 'https://img.test/me.png';
		await page.route('https://img.test/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>' }));
		await seedFake(
			page,
			seed({
				allUsers: { bob: { displayName: 'Bob', photoUrl: 'https://img.test/bob.png', blockedUsers: [] } },
				chats: [
					chat('u1', 'bob', { lastMessageTime: ts(60), participantData: { u1: { name: 'Ana', photo: mine }, bob: { name: 'Bob', photo: mine } } }),
					chat('u1', 'cat', { participantData: { u1: { name: 'Ana', photo: null }, cat: { name: 'Cat Lee', photo: 'https://img.test/cat.png' } } }),
					chat('u1', 'dan', { lastMessageTime: ts(9000), participantData: { u1: { name: 'Ana', photo: null }, dan: { name: 'Dan Ross', photo: null } } })
				]
			})
		);
		await page.goto('/inbox');
		const rows = page.getByTestId('ib-conv');
		await expect(rows).toHaveCount(3);
		await expect(rows.nth(0).locator('img')).toHaveAttribute('src', 'https://img.test/bob.png');
		await expect(rows.nth(1).locator('img')).toHaveAttribute('src', 'https://img.test/cat.png');
		await expect(rows.nth(2).locator('img')).toHaveCount(0);
		await expect(rows.nth(2)).toContainText('DR');
	});
	test('guests are asked to sign in', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/inbox');
		await expect(page.getByTestId('ib-guest')).toBeVisible();
	});

	test('conversations newest first with unread badges; chats with blocked people are hidden; search filters by name', async ({ page }) => {
		await seedFake(page, seed({}, { blockedUsers: ['blocked1'] }));
		await page.goto('/inbox');
		await expect(page.getByTestId('ib-conv')).toHaveCount(2);
		expect(await page.getByTestId('ib-conv').locator('b').allInnerTexts()).toEqual(['Name bob', 'Name cat']);
		await expect(page.getByTestId('ib-badge')).toHaveText('2');
		await expect(page.getByTestId('tab-inbox-badge')).toHaveText('1');
		await page.getByTestId('ib-search').fill('cat');
		await expect(page.getByTestId('ib-conv')).toHaveCount(1);
		await expect(page.getByTestId('ib-select')).toBeVisible();
	});

	test('opening a conversation shows its messages oldest first, listens only to that conversation, and marks it read', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto(`/inbox?chat=${chatId}`);
		await expect(page.getByTestId('ib-msg')).toHaveCount(2);
		expect(await page.getByTestId('ib-msg').locator('.bubble').allInnerTexts()).toEqual(['Bonjour', 'Ça va ?']);
		await expect.poll(async () => (await fake(page)).chatLog.filter((x: any) => x.op === 'markChatAsRead').length).toBeGreaterThan(0);
		expect((await fake(page)).chatLog.find((x: any) => x.op === 'markChatAsRead').args).toEqual({ chatId, me: 'u1' });
		await expect(page.getByTestId('ib-badge')).toHaveCount(0);
		expect([...new Set((await fake(page)).chatSubscriptions.map((s: any) => s.chatId))]).toEqual([chatId]);
	});

	test('send: the message appears at once and the parent document is updated; Enter sends, Shift+Enter does not', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto(`/inbox?chat=${chatId}`);
		await page.getByTestId('ib-text').fill('Très bien, merci');
		await page.getByTestId('ib-text').press('Enter');
		await expect(page.getByTestId('ib-msg')).toHaveCount(3);
		await expect(page.getByTestId('ib-msg').last().locator('.bubble')).toHaveText('Très bien, merci');
		await expect(page.getByTestId('ib-text')).toHaveValue('');
		const sent = (await fake(page)).chatLog.find((x: any) => x.op === 'sendChatMessage').args;
		expect(sent).toMatchObject({ chatId, senderId: 'u1', text: 'Très bien, merci', senderName: 'Ana', otherName: 'Bob' });
		await page.getByTestId('ib-text').fill('line one');
		await page.getByTestId('ib-text').press('Shift+Enter');
		await expect(page.getByTestId('ib-msg')).toHaveCount(3);
	});

	test('a person who blocked me cannot be messaged; a failed write says so', async ({ page }) => {
		await seedFake(page, seed({ chats: [chat('eve', 'u1')], chatMessages: {} }));
		await page.goto('/inbox?chat=eve_u1');
		await page.getByTestId('ib-text').fill('hello');
		await page.getByTestId('ib-send').click();
		await expect(page.getByTestId('ib-notice')).toHaveText('You cannot message this person.');
		await expect(page.getByTestId('ib-msg')).toHaveCount(0);
		await seedFake(page, seed({ chatWriteFail: true }));
		await page.goto(`/inbox?chat=${chatId}`);
		await page.getByTestId('ib-text').fill('hello');
		await page.getByTestId('ib-send').click();
		await expect(page.getByTestId('ib-notice')).toContainText('could not be sent');
	});

	test('?with=<uid> starts the conversation (deterministic id) and opens it', async ({ page }) => {
		await seedFake(page, seed({ chats: [], chatMessages: {} }));
		await page.goto('/inbox?with=bob');
		await expect(page).toHaveURL(/\/inbox\?chat=bob_u1$/);
		const start = (await fake(page)).chatLog.find((x: any) => x.op === 'startChat').args;
		expect(start).toMatchObject({ id: 'bob_u1', me: 'u1', other: 'bob', myName: 'Ana', otherName: 'Bob' });
		await expect(page.getByTestId('ib-with')).toHaveText('Bob');
	});

	test('older messages are loaded on request, 100 at a time, re-listening to the same conversation only', async ({ page }) => {
		const many = Array.from({ length: 130 }, (_, i) => msg(`n${String(i).padStart(3, '0')}`, i % 2 ? 'bob' : 'u1', `Message ${i}`, 1000 - i, true));
		await seedFake(page, seed({ chatMessages: { [chatId]: many } }));
		await page.goto(`/inbox?chat=${chatId}`);
		await expect(page.getByTestId('ib-msg')).toHaveCount(100);
		await page.getByTestId('ib-earlier').click();
		await expect(page.getByTestId('ib-msg')).toHaveCount(130);
		await expect(page.getByTestId('ib-earlier')).toHaveCount(0);
		const subs = (await fake(page)).chatSubscriptions;
		expect(subs.map((s: any) => [s.chatId, s.limit])).toEqual([[chatId, 100], [chatId, 200]]);
	});

	test('translate toggles a translation under a message', async ({ page }) => {
		await seedFake(page, seed());
		await page.route('https://translate.googleapis.com/**', (r) => r.fulfill({ json: [[['Hello', 'Bonjour', null, null, 1]]] }));
		await page.goto(`/inbox?chat=${chatId}`);
		await page.getByTestId('ib-translate').first().click();
		await expect(page.getByTestId('ib-translation').first()).toHaveText('Hello');
		await page.getByTestId('ib-translate').first().click();
		await expect(page.getByTestId('ib-translation')).toHaveCount(0);
	});

	test('accessibility: axe finds no WCAG A/AA violations', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed());
		await page.goto(`/inbox?chat=${chatId}`);
		await expect(page.getByTestId('ib-msg').first()).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('/inbox shared lessons and live stories', () => {
	const lessonDoc = { title: 'Le chat', language: 'fr', type: 'video', videoUrl: 'https://cdn.example/v.mp4', difficulty: 'beginner', content: 'Bonjour.', sentences: ['Bonjour.'], isPublic: true, userId: 'author1', createdAt: ts(500) };
	const withLessonMsg = (text: string) => ({ chatMessages: { bob_u1: [msg('m1', 'bob', text, 300)] } });
	const room = (id: string, host: string, name: string, o: Record<string, unknown> = {}) => ({ id, data: { id, hostId: host, title: `Room ${id}`, language: 'French', level: 'A2', memberCount: 1, maxMembers: 4, hostName: name, hostAvatarUrl: null, isPaid: false, isPrivate: false, isActive: true, roomType: 'audio', createdAt: Date.now() - 1000, members: [], joinRequests: [], bannedUserIds: [], ...o } });

	test('a lesson link in a message becomes a card with the lesson, a link to open it and a missing-lesson notice', async ({ page }) => {
		await seedFake(page, seed({ ...withLessonMsg('Check out this lesson: Le chat\n\nhttps://lingua-flowy.web.app/lesson/l1'), lessonDocs: { l1: lessonDoc } }));
		await page.goto(`/inbox?chat=${chatId}`);
		await expect(page.getByTestId('shared-lesson-title')).toHaveText('Le chat');
		await expect(page.getByTestId('shared-lesson')).toContainText('Video');
		await expect(page.getByTestId('shared-lesson-open')).toHaveAttribute('href', '/lesson/l1');
		await seedFake(page, seed(withLessonMsg('https://fluly.co/lesson/gone')));
		await page.goto(`/inbox?chat=${chatId}`);
		await expect(page.getByTestId('shared-lesson-error')).toHaveText('Lesson not found');
		await seedFake(page, seed({ ...withLessonMsg('https://fluly.io/lesson/bad'), lessonDocs: { bad: 'fail' } }));
		await page.goto(`/inbox?chat=${chatId}`);
		await expect(page.getByTestId('shared-lesson-error')).toHaveText('Failed to load');
	});

	test('Share sends the lesson link to a recent conversation, in the text Flutter writes', async ({ page }) => {
		await seedFake(page, seed({ ...withLessonMsg('https://fluly.co/lesson/l1'), lessonDocs: { l1: lessonDoc } }));
		await page.goto(`/inbox?chat=${chatId}`);
		await page.getByTestId('shared-lesson-share').click();
		await expect(page.getByTestId('share-target')).toHaveCount(3);
		await page.getByTestId('share-target').filter({ hasText: 'Name cat' }).click();
		await expect(page.getByTestId('share-dialog')).toHaveCount(0);
		const sent = (await fake(page)).chatLog.filter((x: any) => x.op === 'sendChatMessage');
		expect(sent).toHaveLength(1);
		expect(sent[0].args).toMatchObject({ chatId: 'cat_u1', senderId: 'u1', text: 'Check out this lesson: Le chat\n\nhttps://fluly.io/lesson/l1' });
	});

	test('a room link in a message offers Join room', async ({ page }) => {
		await seedFake(page, seed(withLessonMsg('Practice with me https://fluly.co/r/AB12c')));
		await page.goto(`/inbox?chat=${chatId}`);
		await expect(page.getByTestId('ib-room-link')).toHaveAttribute('href', '/r/AB12c');
	});

	test('Go live in the chat composer opens the create-room sheet on /speak, and the live bar entry does the same', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto(`/inbox?chat=${chatId}`);
		await expect(page.getByTestId('ib-golive')).toHaveAttribute('href', '/speak?create=1');
		await expect(page.getByTestId('ib-golive')).toHaveAccessibleName('Go Live');
		await page.getByTestId('ib-golive').click();
		await expect(page).toHaveURL(/\/speak$/);
		await expect(page.getByTestId('rm-dialog')).toBeVisible();
		await page.goto('/inbox');
		await page.getByTestId('live-go').click();
		await expect(page.getByTestId('rm-dialog')).toBeVisible();
	});

	test('the live bar: Go live, then active rooms of people I follow first (starred), never mine, blocked hosts or closed rooms', async ({ page }) => {
		await seedFake(page, seed({ rooms: [room('r1', 'x1', 'Xavi'), room('r2', 'f1', 'Fran'), room('r3', 'u1', 'Ana'), room('r4', 'bad', 'Bad'), room('r5', 'x2', 'Gone', { isActive: false })] }, { following: ['f1'], blockedUsers: ['bad'] }));
		await page.goto('/inbox');
		await expect(page.getByTestId('live-go')).toHaveAttribute('href', '/speak?create=1');
		const rooms = page.getByTestId('live-room');
		await expect(rooms).toHaveCount(2);
		await expect(rooms.nth(0)).toContainText('Fran');
		await expect(rooms.nth(0).getByLabel('Following')).toBeVisible();
		await expect(rooms.nth(1)).toContainText('Xavi');
		await expect(rooms.nth(1)).toHaveAttribute('href', '/r/r1');
	});
});
