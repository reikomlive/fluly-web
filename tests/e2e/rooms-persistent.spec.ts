import { expect, type Page } from '@playwright/test';
import { test, seedFake } from './helpers';

test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const live = (page: Page) => page.evaluate(() => (window as any).__flulyLiveLog as Array<{ op: string; args?: any }>);
const member = (uid: string, name: string, host = false) => ({ uid, displayName: name, avatarUrl: null, joinedAt: Date.now(), isHost: host, xp: 5 });
const room = (id: string, o: Record<string, unknown> = {}) => ({ id, data: { id, hostId: 'host', title: `Room ${id}`, language: 'French', level: 'A2', memberCount: 1, maxMembers: 4, hostName: 'Hana', isPaid: false, isPrivate: false, roomType: 'audio', createdAt: Date.now() - 1000, members: [member('host', 'Hana', true)], joinRequests: [], bannedUserIds: [], ...o } });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const base = (extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, rooms: [room('abc23')], ...extra });
async function mockToken(page: Page) {
	await page.route('https://linguaflowy.netlify.app/**', (r) => r.fulfill({ status: 200, json: { token: 'jwt-123' }, headers: { 'access-control-allow-origin': '*' } }));
}
/** A client-side navigation (no reload): SvelteKit follows a link added to the page. */
async function navigate(page: Page, href: string) {
	await page.evaluate((h) => {
		const a = document.createElement('a');
		a.href = h;
		a.id = '__nav';
		document.body.append(a);
		a.click();
		a.remove();
	}, href);
}
async function join(page: Page) {
	await mockToken(page);
	await page.goto('/speak/room/abc23');
	await page.getByTestId('rv-join').click();
	await expect(page.getByTestId('rv-people')).toBeVisible();
}
const count = async (page: Page, op: string) => (await live(page)).filter((x) => x.op === op).length;
const calls = async (page: Page, op: string) => (await fake(page)).roomLog.filter((x: any) => x.op === op).length;

test.describe('the call outlives the room page', () => {
	test('leaving the room page keeps the call, the mini player controls it, and the room route reattaches without reconnecting', async ({ page }) => {
		await seedFake(page, base());
		await join(page);
		await page.getByTestId('rv-mic').click();
		await expect(page.getByTestId('rv-mic')).toHaveAttribute('aria-pressed', 'true');
		await page.evaluate(() => ((window as any).__noReload = 'same-document'));
		await expect(page.getByTestId('mini-room')).toHaveCount(0); // not while the room is on screen
		await navigate(page, '/home');
		await expect(page).toHaveURL(/\/home$/);
		expect(await page.evaluate(() => (window as any).__noReload)).toBe('same-document');
		const mini = page.getByTestId('mini-room');
		await expect(mini).toBeVisible();
		await expect(mini).toContainText('Room abc23');
		expect((await live(page)).map((x) => x.op)).not.toContain('disconnect');
		// mute toggle: the mic state was kept (on), the button turns it off
		await expect(page.getByTestId('mini-mic')).toHaveAccessibleName('Mute');
		await page.getByTestId('mini-mic').click();
		await expect(page.getByTestId('mini-mic')).toHaveAccessibleName('Unmute');
		expect((await live(page)).filter((x) => x.op === 'setMic').map((x) => x.args)).toEqual([true, false]);
		// speaking indicator
		await page.evaluate(() => (window as any).__flulyLive.join('host', 'Hana'));
		await page.evaluate(() => (window as any).__flulyLive.speak('host', true));
		await expect(page.getByTestId('mini-speaking')).toContainText('Hana');
		// return: the same session, no new token, join or connection
		await page.getByTestId('mini-return').click();
		await expect(page).toHaveURL(/\/speak\/room\/abc23$/);
		await expect(page.getByTestId('rv-people')).toBeVisible();
		await expect(page.getByTestId('rv-mic')).toHaveAttribute('aria-pressed', 'false');
		await expect(page.getByTestId('mini-room')).toHaveCount(0);
		expect(await count(page, 'connect')).toBe(1);
		expect(await calls(page, 'joinRoom')).toBe(1);
		expect(await count(page, 'disconnect')).toBe(0);
	});

	test('a lesson page keeps its controls free: a small pill at the top end, mute works, and the chunk is not loaded without a call', async ({ page }) => {
		await seedFake(page, base());
		await page.route('**/catalog/cards/**', (r) => r.fulfill({ status: 404, body: '' }));
		await page.goto('/lesson/fx_audio_en');
		await expect(page.getByTestId('lesson-bar')).toBeVisible();
		await expect(page.getByTestId('mini-room')).toHaveCount(0);
		const before = (await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name))).filter((n) => /MiniRoom/.test(n));
		expect(before).toEqual([]);
		// join in another document, then come to the lesson through the app
		await mockToken(page);
		await page.goto('/speak/room/abc23');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
		await navigate(page, '/lesson/fx_audio_en');
		await expect(page.getByTestId('lesson-bar')).toBeVisible();
		const mini = page.getByTestId('mini-room');
		await expect(mini).toBeVisible();
		const [m, bar] = await Promise.all([mini.boundingBox(), page.getByTestId('lesson-bar').boundingBox()]);
		expect(m!.y).toBeLessThan(100); // top
		expect(m!.y + m!.height).toBeLessThan(bar!.y);
		const exit = await page.getByTestId('reader-exit').boundingBox();
		expect(m!.x).toBeGreaterThan(exit!.x + exit!.width);
		await page.getByTestId('mini-mic').click();
		await expect(page.getByTestId('mini-mic')).toHaveAccessibleName('Mute');
		expect((await live(page)).filter((x) => x.op === 'setMic').map((x) => x.args)).toEqual([true]);
		expect(await count(page, 'disconnect')).toBe(0);
	});

	test('the mini player is labelled and axe clean', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base());
		await join(page);
		await navigate(page, '/home');
		await expect(page.getByTestId('mini-room')).toBeVisible();
		for (const id of ['mini-mic', 'mini-cam', 'mini-return', 'mini-leave']) await expect(page.getByTestId(id)).toHaveAccessibleName(/\S/);
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).include('[data-testid="mini-room"]').analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});

	test('the host removing me or the connection dropping ends the call and hides the mini player', async ({ page }) => {
		await seedFake(page, base());
		await join(page);
		await navigate(page, '/home');
		await expect(page.getByTestId('mini-room')).toBeVisible();
		await page.evaluate(() => (window as any).__flulyLive.drop());
		await expect(page.getByTestId('mini-room')).toHaveCount(0);
		await expect(page.getByTestId('toast')).toHaveText('The connection was lost');
	});

	test('a full reload ends the call (the entry is removed, nothing stays connected)', async ({ page }) => {
		await seedFake(page, base());
		await join(page);
		await navigate(page, '/home');
		await expect(page.getByTestId('mini-room')).toBeVisible();
		await page.reload();
		await expect(page.getByTestId('mini-room')).toHaveCount(0);
	});

	test('Leave asks first: Cancel and Escape keep the call and return focus; the settings menu asks too', async ({ page }) => {
		await seedFake(page, base());
		await join(page);
		await page.getByTestId('rv-leave').click();
		await expect(page.getByTestId('rv-leave-dialog')).toContainText('Stop watching?');
		await page.getByTestId('rv-leave-cancel').click();
		await expect(page.getByTestId('rv-leave-dialog')).toHaveCount(0);
		await expect(page.getByTestId('rv-leave')).toBeFocused();
		await page.getByTestId('rv-leave').click();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('rv-leave-dialog')).toHaveCount(0);
		await expect(page.getByTestId('rv-leave')).toBeFocused();
		expect(await count(page, 'disconnect')).toBe(0);
		await page.getByTestId('rv-menu').click();
		await page.getByTestId('rv-menu-leave').click();
		await expect(page.getByTestId('rv-leave-dialog')).toBeVisible();
		await page.getByTestId('rv-leave-confirm').click();
		await expect(page.getByTestId('rv-ended')).toHaveText('left');
		expect(await count(page, 'disconnect')).toBe(1);
		expect(await calls(page, 'leaveRoom')).toBe(1);
	});

	test('Leave in the mini player asks first, then disconnects and removes my entry', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base());
		await join(page);
		await navigate(page, '/home');
		await page.getByTestId('mini-leave').click();
		await expect(page.getByTestId('rv-leave-dialog')).toContainText('Leave Room?');
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).include('[data-testid="rv-leave-dialog"]').analyze();
		expect(r.violations.map((v) => v.id)).toEqual([]);
		await page.getByTestId('rv-leave-cancel').click();
		await expect(page.getByTestId('mini-leave')).toBeFocused();
		expect(await count(page, 'disconnect')).toBe(0);
		await page.getByTestId('mini-leave').click();
		await page.getByTestId('rv-leave-confirm').click();
		await expect(page.getByTestId('mini-room')).toHaveCount(0);
		expect(await count(page, 'disconnect')).toBe(1);
		await expect.poll(() => calls(page, 'leaveRoom')).toBe(1);
		expect(await calls(page, 'deleteRoom')).toBe(0);
	});

	test('the host is asked to end the session for everyone, which also deletes the room', async ({ page }) => {
		await seedFake(page, base({ sessionUid: 'host', users: { host: { email: 'h@b.c', profile: { ...profile, displayName: 'Hana' } } } }));
		await join(page);
		await navigate(page, '/home');
		await page.getByTestId('mini-leave').click();
		await expect(page.getByTestId('rv-leave-dialog')).toContainText('End Session?');
		await expect(page.getByTestId('rv-leave-confirm')).toHaveText('End Session');
		await page.getByTestId('rv-leave-confirm').click();
		await expect(page.getByTestId('mini-room')).toHaveCount(0);
		await expect.poll(() => calls(page, 'deleteRoom')).toBe(1);
	});
});

test.describe('the chat beside the video', () => {
	const say = (page: Page, id: string, text: string) => page.evaluate(([i, t]) => (window as any).__flulyLive.chat('host', { id: i, text: t, senderId: 'host', senderName: 'Hana', createdAt: Date.now() }), [id, text]);
	test('desktop: the chat is beside the video, collapses with a toggle, and the unread badge counts what arrived meanwhile', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await page.setViewportSize({ width: 1400, height: 900 });
		await seedFake(page, base());
		await join(page);
		const grid = await page.getByTestId('rv-grid').boundingBox();
		const chat = await page.locator('#rv-chat').boundingBox();
		expect(chat!.x).toBeGreaterThan(grid!.x + grid!.width);
		expect(Math.abs(chat!.y - grid!.y)).toBeLessThan(200);
		const toggle = page.getByTestId('rv-chat-toggle');
		await expect(toggle).toHaveAttribute('aria-expanded', 'true');
		await expect(page.getByTestId('rv-chat-badge')).toHaveCount(0);
		await say(page, 'm1', 'Hola'); // visible: no badge
		await expect(page.getByTestId('rv-msgs')).toContainText('Hana Hola');
		await expect(page.getByTestId('rv-chat-badge')).toHaveCount(0);
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await expect(page.locator('#rv-chat')).toHaveCount(0);
		await say(page, 'm2', 'Uno');
		await say(page, 'm3', 'Dos');
		await expect(page.getByTestId('rv-chat-badge')).toHaveText('2');
		await expect(toggle).toHaveAccessibleName(/^Chat\s*, 2 unread messages$/);
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await toggle.click();
		await expect(page.getByTestId('rv-chat-badge')).toHaveCount(0);
		await expect(page.getByTestId('rv-msgs')).toContainText('Dos');
		// my own message and the chat still work from the side panel
		await page.getByTestId('rv-text').fill('Salut');
		await page.getByTestId('rv-send').click();
		await expect(page.getByTestId('rv-msgs')).toContainText('Ana Salut');
	});
	test('phones keep the chat below, with no toggle', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 800 });
		await seedFake(page, base());
		await join(page);
		await expect(page.getByTestId('rv-chat-toggle')).toHaveCount(0);
		const people = await page.getByTestId('rv-people').boundingBox();
		const chat = await page.locator('#rv-chat').boundingBox();
		expect(chat!.y).toBeGreaterThan(people!.y);
		expect(Math.abs(chat!.x - people!.x)).toBeLessThan(20);
	});
});

test.describe('invite to recent chats', () => {
	const chatDoc = (other: string, name: string, secAgo: number) => ({ id: ['u1', other].sort().join('_'), data: { participants: ['u1', other], lastMessage: 'Salut', lastMessageTime: { seconds: Math.floor(Date.now() / 1000) - secAgo, nanoseconds: 0 }, lastSenderId: other, isRead: true, unreadCount: 0, participantData: { u1: { name: 'Ana', photo: null }, [other]: { name, photo: null } } } });
	const chats = [chatDoc('bob', 'Bob Lee', 60), chatDoc('cat', 'Cat Ross', 600), chatDoc('blocked1', 'Blocked One', 900)];
	test('Invite lists recent chats (not blocked people); one tap sends the room message as Flutter does, then returns to the room controls', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base({ chats, users: { u1: { email: 'a@b.c', profile: { ...profile, doc: { blockedUsers: ['blocked1'] } } } } }));
		await join(page);
		await page.getByTestId('rv-menu').click();
		await page.getByTestId('rv-invite').click();
		const dlg = page.getByTestId('rv-invite-dialog');
		await expect(dlg.getByRole('heading', { name: 'Invite' })).toBeVisible();
		await expect(page.getByTestId('share-target')).toHaveText(['Bob Lee', 'Cat Ross']);
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).include('[data-testid="rv-invite-dialog"]').analyze();
		expect(r.violations.map((v) => v.id)).toEqual([]);
		await page.getByTestId('share-target').filter({ hasText: 'Cat Ross' }).click();
		await expect(page.getByTestId('toast')).toHaveText('Sent to Cat Ross');
		await expect(dlg).toHaveCount(0);
		await expect(page.getByTestId('rv-menu')).toBeFocused();
		const sent = (await fake(page)).chatLog.filter((x: any) => x.op === 'sendChatMessage');
		expect(sent).toHaveLength(1);
		expect(sent[0].args).toMatchObject({ chatId: 'cat_u1', senderId: 'u1', text: 'Join my French class!\n\nRoom: Room abc23\nCode: abc23\nLink: https://fluly.io/r/abc23' });
		expect(await count(page, 'disconnect')).toBe(0); // the call goes on
	});
	test('Copy Link copies the room link; Escape closes the sheet', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await seedFake(page, base());
		await join(page);
		await page.getByTestId('rv-menu').click();
		await page.getByTestId('rv-invite').click();
		await expect(page.getByTestId('share-none')).toHaveText('No conversations yet.');
		await page.getByTestId('share-copy').click();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://fluly.io/r/abc23');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('rv-invite-dialog')).toHaveCount(0);
		await expect(page.getByTestId('rv-menu')).toBeFocused();
	});
});
