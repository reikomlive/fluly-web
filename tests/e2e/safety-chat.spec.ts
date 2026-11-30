import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const ts = (secAgo: number) => ({ seconds: Math.floor(Date.now() / 1000) - secAgo, nanoseconds: 0 });
const chat = { id: 'bob_u1', data: { participants: ['u1', 'bob'], lastMessage: 'Salut', lastMessageTime: ts(60), lastSenderId: 'bob', isRead: true, unreadCount: 0, participantData: { u1: { name: 'Ana', photo: null }, bob: { name: 'Bob', photo: null } } } };
const msg = (i: number, sender = i % 2 ? 'bob' : 'u1') => ({ id: `m${String(i).padStart(3, '0')}`, data: { senderId: sender, text: `Message number ${i}`, createdAt: ts(2000 - i), isRead: true } });
const many = Array.from({ length: 60 }, (_, i) => msg(i));
const seed = (extra: Record<string, unknown> = {}, doc: Record<string, unknown> = {}) => ({
	sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, doc } } }, allUsers: { bob: { displayName: 'Bob', blockedUsers: [] } },
	chats: [chat], chatMessages: { bob_u1: many }, ...extra
});
const settle = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); // scroll events fire on the next frame
const atEnd = (page: Page) => page.getByTestId('ib-messages').evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight < 4);

test.describe('chat safety', () => {
	test('the header has the safety menu: Block asks, blocks, and the composer is replaced by the notice; Unblock brings it back', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/inbox?chat=bob_u1');
		await expect(page.getByTestId('ib-text')).toBeVisible();
		await page.getByTestId('safety-menu').click();
		await page.getByTestId('safety-block').click();
		await page.getByTestId('safety-confirm-block').click();
		await expect(page.getByTestId('ib-blocked')).toHaveText('You blocked this person. Unblock them from the menu above to send a message.');
		await expect(page.getByTestId('ib-text')).toHaveCount(0);
		await expect(page.getByTestId('ib-send')).toHaveCount(0);
		expect((await fake(page)).safetyWrites).toEqual([{ kind: 'block', me: 'u1', target: 'bob' }]);
		await page.getByTestId('safety-menu').click();
		await page.getByTestId('safety-unblock').click();
		await expect(page.getByTestId('ib-text')).toBeVisible();
		await expect(page.getByTestId('ib-blocked')).toHaveCount(0);
	});

	test('a conversation with someone I already blocked opens with the notice', async ({ page }) => {
		await seedFake(page, seed({}, { blockedUsers: ['bob'] }));
		await page.goto('/inbox?chat=bob_u1');
		await expect(page.getByTestId('ib-blocked')).toBeVisible();
		await expect(page.getByTestId('ib-text')).toHaveCount(0);
	});

	test('Report from the chat header sends the report', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/inbox?chat=bob_u1');
		await page.getByTestId('safety-menu').click();
		await page.getByTestId('safety-report').click();
		await page.getByTestId('safety-reason').fill('Harassing me');
		await page.getByTestId('safety-send-report').click();
		await expect(page.getByTestId('safety-status')).toHaveText('Thanks. We will review your report.');
		expect((await fake(page)).safetyWrites).toEqual([{ kind: 'report', me: 'u1', target: 'bob', reason: 'Harassing me' }]);
	});

	test('axe is clean in the chat with the menu open, and nothing overflows at 360px', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await page.setViewportSize({ width: 360, height: 740 });
		await seedFake(page, seed({}, { blockedUsers: ['bob'] }));
		await page.goto('/inbox?chat=bob_u1');
		await page.getByTestId('safety-menu').click();
		await page.waitForTimeout(400);
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	});
});

test.describe('the message list follows the newest message', () => {
	test('it opens at the newest message', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/inbox?chat=bob_u1');
		await expect(page.getByTestId('ib-msg')).toHaveCount(60);
		await expect.poll(() => atEnd(page)).toBe(true);
	});

	test('a new message follows when I am near the end, and stays put when I read older ones', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/inbox?chat=bob_u1');
		await expect(page.getByTestId('ib-msg')).toHaveCount(60);
		await expect.poll(() => atEnd(page)).toBe(true);
		await page.evaluate(() => (window as any).__flulyFake.receiveMessage('bob_u1', 'bob', 'Brand new one'));
		await expect(page.getByTestId('ib-msg')).toHaveCount(61);
		await expect.poll(() => atEnd(page)).toBe(true);
		await page.getByTestId('ib-messages').evaluate((el) => (el.scrollTop = 0));
		await settle(page);
		await page.evaluate(() => (window as any).__flulyFake.receiveMessage('bob_u1', 'bob', 'Another one'));
		await expect(page.getByTestId('ib-msg')).toHaveCount(62);
		expect(await atEnd(page)).toBe(false);
		expect(await page.getByTestId('ib-messages').evaluate((el) => el.scrollTop)).toBeLessThan(50);
	});

	test('after I send, the list jumps to my message even when I was reading older ones', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/inbox?chat=bob_u1');
		await expect(page.getByTestId('ib-msg')).toHaveCount(60);
		await page.getByTestId('ib-messages').evaluate((el) => (el.scrollTop = 0));
		await page.getByTestId('ib-text').fill('My reply');
		await page.getByTestId('ib-send').click();
		await expect(page.getByTestId('ib-msg')).toHaveCount(61);
		await expect.poll(() => atEnd(page)).toBe(true);
	});
});
