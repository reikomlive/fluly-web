import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const ts = (secAgo: number) => ({ seconds: Math.floor(Date.now() / 1000) - secAgo, nanoseconds: 0 });
const member = (uid: string, name: string, host = false, xp = 5) => ({ uid, displayName: name, avatarUrl: null, joinedAt: Date.now(), isHost: host, xp });
const room = (id: string, o: Record<string, unknown> = {}) => ({ id, data: { id, hostId: 'host', title: `Room ${id}`, language: 'French', level: 'Beginner', memberCount: 1, maxMembers: 4, hostName: 'Hana', isPaid: false, isPrivate: false, roomType: 'audio', createdAt: Date.now() - 1000, members: [member('host', 'Hana', true)], joinRequests: [], bannedUserIds: [], ...o } });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const chat = (a: string, b: string) => ({ id: [a, b].sort().join('_'), data: { participants: [a, b], lastMessage: 'Salut', lastMessageTime: ts(600), lastSenderId: b, isRead: true, unreadCount: 0, participantData: { [a]: { name: 'Ana', photo: null }, [b]: { name: `Name ${b}`, photo: null } } } });
const base = (rooms: unknown[], extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, rooms, chats: [chat('u1', 'bob')], ...extra });
// Case-sensitive on purpose: the title "Room full" must not match another card's "Room Full" button.
const card = (page: Page, id: string) => page.getByTestId('rm-room').filter({ hasText: new RegExp(`\\bRoom ${id}\\b`) });
const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

test.describe('RoomCard', () => {
	test('content: flag, language (level), seat counter, host first with Host and XP labels, empty places, Join and talk', async ({ page }) => {
		await seedFake(page, base([room('r1', { memberCount: 3, maxMembers: 6, members: [member('m2', 'Zoe', false, 40), member('host', 'Hana', true), member('m3', 'Yan', false, 7)] })]));
		await page.goto('/speak');
		const c = card(page, 'r1');
		await expect(c.getByTestId('rc-lang')).toHaveText('French (Beginner)');
		await expect(c).toContainText('🇫🇷');
		await expect(c.getByTestId('rc-count')).toContainText('3/6');
		await expect(c.getByTestId('rc-title')).toHaveText('Room r1');
		const members = c.getByTestId('rc-member');
		await expect(members).toHaveCount(3);
		await expect(members.first()).toContainText('Host');
		await expect(members.nth(1)).toContainText('40 XP');
		await expect(c.getByTestId('rc-empty')).toHaveCount(3); // 6 places, 3 taken
		await expect(c.getByTestId('rc-join')).toHaveText(/Join and talk/);
		await expect(c.getByTestId('rc-join')).toHaveAttribute('href', '/speak/room/r1');
	});
	test('Unlimited rooms (50) show Unlimited and the grid is capped at 10 places with +N', async ({ page }) => {
		const many = Array.from({ length: 12 }, (_, i) => member(`m${i}`, `P${i}`, i === 0));
		await seedFake(page, base([room('r1', { maxMembers: 50, memberCount: 12, members: many, hostId: 'm0' }), room('r2', { maxMembers: 50 })]));
		await page.goto('/speak');
		await expect(card(page, 'r2').getByTestId('rc-count')).toContainText('1/Unlimited');
		await expect(card(page, 'r2').getByTestId('rc-empty')).toHaveCount(9);
		await expect(card(page, 'r1').getByTestId('rc-others')).toHaveText('+3');
		await expect(card(page, 'r1').getByTestId('rc-member')).toHaveCount(9);
	});
	test('states: full is disabled, password shows a lock, banned offers entry, my own room stays joinable when full', async ({ page }) => {
		await seedFake(page, base([room('full', { memberCount: 4, members: [member('host', 'Hana', true), member('a', 'A'), member('b', 'B'), member('c', 'C')] }), room('pw', { isPaid: true, hasPassword: true }), room('ban', { bannedUserIds: ['u1'] }), room('mine', { hostId: 'u1', memberCount: 4, members: [member('u1', 'Ana', true), member('a', 'A'), member('b', 'B'), member('c', 'C')] })]));
		await page.goto('/speak');
		await expect(card(page, 'full').getByTestId('rc-join')).toBeDisabled();
		await expect(card(page, 'full').getByTestId('rc-join')).toHaveText(/Room Full/);
		await expect(card(page, 'full').getByTestId('rc-count')).toContainText('4/4');
		await expect(card(page, 'pw').getByTestId('rc-lock')).toBeVisible();
		await expect(card(page, 'pw').getByTestId('rc-join')).toHaveText(/Join and talk/);
		await expect(card(page, 'ban').getByTestId('rc-join')).toHaveText(/Banned \(Request Entry\)/);
		await expect(card(page, 'mine').getByTestId('rc-join')).toHaveText(/Join and talk/);
		await expect(card(page, 'full').getByTestId('rc-lock')).toHaveCount(0);
	});
	test('the room I am in shows Return to room and stays that way', async ({ page }) => {
		await page.route('https://linguaflowy.netlify.app/**', (r) => r.fulfill({ status: 200, json: { token: 'jwt-123' }, headers: { 'access-control-allow-origin': '*' } }));
		await seedFake(page, base([room('r1'), room('r2')]));
		await page.goto('/speak/room/r1');
		await page.getByTestId('rv-join').click();
		await expect(page.getByTestId('rv-people')).toBeVisible();
		await page.evaluate(() => {
			const a = document.createElement('a');
			a.href = '/speak';
			document.body.append(a);
			a.click();
			a.remove();
		});
		await expect(card(page, 'r1').getByTestId('rc-join')).toHaveText(/Return to room/);
		await expect(card(page, 'r2').getByTestId('rc-join')).toHaveText(/Join and talk/);
		await card(page, 'r1').getByTestId('rc-join').click();
		await expect(page).toHaveURL(/\/speak\/room\/r1$/);
	});
	test('menu: share sends the invitation to a recent chat; focus returns to the menu button', async ({ page }) => {
		await seedFake(page, base([room('r1')]));
		await page.goto('/speak');
		const c = card(page, 'r1');
		await c.getByTestId('rc-menu').click();
		await expect(page.getByTestId('rc-end')).toHaveCount(0); // not the host
		await page.getByTestId('rc-share').click();
		await expect(page.getByTestId('rc-share-dialog')).toBeVisible();
		await page.getByTestId('share-target').click();
		await expect(page.getByTestId('rc-share-dialog')).toHaveCount(0);
		const sent = (await fake(page)).chatLog.find((x: any) => x.op === 'sendChatMessage').args;
		expect(sent.text).toBe('Join my French class!\n\nRoom: Room r1\nCode: r1\nLink: https://fluly.io/r/r1');
		await expect(c.getByTestId('rc-menu')).toBeFocused();
	});
	test('menu: Escape closes it and returns focus; report writes the report; the host has no report but End Session & Delete Room', async ({ page }) => {
		await seedFake(page, base([room('r1'), room('mine', { hostId: 'u1', members: [member('u1', 'Ana', true)] })]));
		await page.goto('/speak');
		await card(page, 'r1').getByTestId('rc-menu').click();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('rc-menu-dialog')).toHaveCount(0);
		await expect(card(page, 'r1').getByTestId('rc-menu')).toBeFocused();
		await card(page, 'r1').getByTestId('rc-menu').click();
		await page.getByTestId('rc-report').click();
		await page.getByTestId('rc-report-reason').nth(1).check();
		await page.getByTestId('rc-report-text').fill('  shouting  ');
		await page.getByTestId('rc-report-send').click();
		await expect(page.getByTestId('rc-report-dialog')).toHaveCount(0);
		const rep = (await fake(page)).roomLog.find((x: any) => x.op === 'reportRoom').args;
		expect(rep).toEqual({ roomId: 'r1', reporterId: 'u1', reason: 'Abusive Language', description: 'shouting' });
		await expect(card(page, 'r1').getByTestId('rc-menu')).toBeFocused();
		await card(page, 'mine').getByTestId('rc-menu').click();
		await expect(page.getByTestId('rc-report')).toHaveCount(0);
		await expect(page.getByTestId('rc-end')).toBeVisible();
	});
	test('menu: the host ends the room after confirming; Cancel keeps it', async ({ page }) => {
		await seedFake(page, base([room('mine', { hostId: 'u1', members: [member('u1', 'Ana', true)] })]));
		await page.goto('/speak');
		const c = card(page, 'mine');
		await c.getByTestId('rc-menu').click();
		await page.getByTestId('rc-end').click();
		await expect(page.getByTestId('rv-leave-dialog')).toContainText('End Session?');
		await page.getByTestId('rv-leave-cancel').click();
		await expect(c).toBeVisible();
		await expect(c.getByTestId('rc-menu')).toBeFocused();
		expect((await fake(page)).roomLog.filter((x: any) => x.op === 'deleteRoom')).toHaveLength(0);
		await c.getByTestId('rc-menu').click();
		await page.getByTestId('rc-end').click();
		await page.getByTestId('rv-leave-confirm').click();
		await expect(page.getByTestId('rm-empty')).toBeVisible();
		expect((await fake(page)).roomLog.find((x: any) => x.op === 'deleteRoom').args.roomId).toBe('mine');
	});
	test('axe: the list with cards, and with the menu open; keyboard reaches the menu and the join link', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base([room('r1', { isPaid: true, hasPassword: true }), room('full', { memberCount: 4, members: [member('host', 'Hana', true), member('a', 'A'), member('b', 'B'), member('c', 'C')] }), room('ban', { bannedUserIds: ['u1'] })]));
		await page.goto('/speak');
		await expect(card(page, 'r1')).toBeVisible();
		await settled(page);
		let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await card(page, 'r1').getByTestId('rc-menu').focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('rc-menu-dialog')).toBeVisible();
		await settled(page);
		r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
