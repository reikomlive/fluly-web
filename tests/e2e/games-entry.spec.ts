import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const sec = (ms: number) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0 });
const member = (uid: string, name: string, host = false) => ({ uid, displayName: name, avatarUrl: null, joinedAt: Date.now(), isHost: host, xp: 5 });
const room = (id: string, n: number) => ({ id, data: { id, hostId: 'host', title: `Room ${id}`, language: 'French', level: 'A2', memberCount: 1, maxMembers: 4, hostName: 'Hana', isPaid: false, isPrivate: false, roomType: 'audio', createdAt: Date.now() - n * 1000, members: [member('host', 'Hana', true)], joinRequests: [], bannedUserIds: [] } });
const challenge = (id = 'c1') => ({ challengeId: id, fromUserId: 'bob', fromDisplayName: 'Bob', fromPhotoUrl: null, toUserId: 'u1', gameType: 'wordDuel', languageCode: 'fr', difficultyLevel: 'beginner', status: 'pending', createdAt: sec(Date.now()), expiresAt: sec(Date.now() + 120_000), sessionId: null });
const base = (extra: Record<string, unknown> = {}, uid: string | null = 'u1') => ({
	sessionUid: uid,
	users: uid ? { [uid]: { email: 'a@b.c', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' } } } : {},
	rooms: [room('r1', 1), room('r2', 2), room('r3', 3)],
	...extra
});
/** The feed's items in order, ignoring the sections' own testids on rooms. */
const feed = (page: Page) => page.locator('[data-testid="rm-list"] > li').evaluateAll((els) => els.map((e) => (['games', 'practice', 'people'].find((k) => e.querySelector(`[data-testid="${k}-row"]`)) ?? 'room')));
const raw = (page: Page, p: string) => page.evaluate((x) => (window as any).__flulyFake.gameRaw(x), p);

test.describe('/speak games entry', () => {
	test('signed in: the games row sits after the second room', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/speak');
		await expect(page.getByTestId('games-row')).toBeVisible();
		const kinds = await feed(page);
		expect(kinds).toEqual(['room', 'room', 'games', 'room', 'practice', 'people']); // the Help Others and People rows follow the last room
		await expect(page.getByTestId('ge-duel')).toContainText('Word Duel');
		await expect(page.getByTestId('ge-squash')).toHaveAttribute('href', '/games/lingua-squash');
		await expect(page.getByTestId('ge-all')).toHaveAttribute('href', '/game-hub');
	});
	test('with one room or none the row follows them; guests see no row', async ({ page }) => {
		await seedFake(page, base({ rooms: [room('r1', 1)] }));
		await page.goto('/speak');
		await expect(page.getByTestId('games-row')).toBeVisible();
		const kinds = await feed(page);
		expect(kinds).toEqual(['room', 'games', 'practice', 'people']);
	});
	test('guests do not get the games row', async ({ page }) => {
		await seedFake(page, base({}, null));
		await page.goto('/speak');
		await expect(page.getByTestId('rm-room')).toHaveCount(3);
		await page.waitForTimeout(500);
		await expect(page.getByTestId('games-row')).toHaveCount(0);
	});
	test('an incoming challenge opens a sheet; Accept creates a session and opens the duel', async ({ page }) => {
		await seedFake(page, base({ gameDocs: { 'games/wordDuel/challenges/c1': challenge() } }));
		await page.goto('/speak');
		await expect(page.getByTestId('ch-sheet')).toContainText('Bob challenged you!');
		await expect(page.getByTestId('ch-ring')).toHaveAccessibleName(/\d+ seconds left/);
		await page.getByTestId('ch-accept').click();
		await expect(page).toHaveURL(/\/games\/word-duel\?session=/);
		const sid = new URL(page.url()).searchParams.get('session')!;
		expect(await raw(page, 'games/wordDuel/challenges/c1')).toMatchObject({ status: 'accepted', sessionId: sid });
	});
	test('Decline marks it declined and closes the sheet', async ({ page }) => {
		await seedFake(page, base({ gameDocs: { 'games/wordDuel/challenges/c1': challenge() } }));
		await page.goto('/speak');
		await page.getByTestId('ch-decline').click();
		await expect(page.getByTestId('ch-sheet')).toHaveCount(0);
		expect(await raw(page, 'games/wordDuel/challenges/c1')).toMatchObject({ status: 'declined' });
	});
	test('a sheet that is not answered declines itself after 30 seconds', async ({ page }) => {
		await page.clock.install();
		await seedFake(page, base({ gameDocs: { 'games/wordDuel/challenges/c1': challenge() } }));
		await page.goto('/speak');
		await expect(page.getByTestId('ch-sheet')).toBeVisible();
		await page.clock.runFor(31_000);
		await expect(page.getByTestId('ch-sheet')).toHaveCount(0);
		expect(await raw(page, 'games/wordDuel/challenges/c1')).toMatchObject({ status: 'declined' });
	});
	test('a challenge that arrives later opens the sheet', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/speak');
		await expect(page.getByTestId('games-row')).toBeVisible();
		await expect(page.getByTestId('ch-sheet')).toHaveCount(0);
		await page.evaluate((c) => (window as any).__flulyFake.gamePatch('games/wordDuel/challenges/c9', c), challenge('c9'));
		await expect(page.getByTestId('ch-sheet')).toBeVisible();
	});
	test('axe: the page with the sheet open, and the row alone; keyboard reaches Accept', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base());
		await page.goto('/speak');
		await expect(page.getByTestId('games-row')).toBeVisible();
		let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.evaluate((c) => (window as any).__flulyFake.gamePatch('games/wordDuel/challenges/c9', c), challenge('c9'));
		await expect(page.getByTestId('ch-sheet')).toBeVisible();
		// axe measures colours: let the sheet's fade-in finish first
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('ch-sheet')).toBeVisible(); // not dismissible
		await expect(page.getByTestId('ch-decline')).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(page.getByTestId('ch-accept')).toBeFocused();
	});
});
