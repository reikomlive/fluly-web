import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const ts = (ago: number) => ({ seconds: Math.floor(Date.now() / 1000) - ago, nanoseconds: 0 });
const member = { uid: 'host', displayName: 'Hana', avatarUrl: null, joinedAt: Date.now(), isHost: true, xp: 5 };
const room = (n: number) => ({ id: `r${n}`, data: { id: `r${n}`, hostId: 'host', title: `Room ${n}`, language: 'French', level: 'A2', memberCount: 1, maxMembers: 4, hostName: 'Hana', isPaid: false, isPrivate: false, roomType: 'audio', createdAt: Date.now() - n * 1000, members: [member], joinRequests: [], bannedUserIds: [] } });
const post = (id: string, o: Record<string, unknown>) => ({ id, data: { userId: 'other', displayName: 'Otto', textContent: `Text ${id}`, language: 'en', relatedWords: [], correctionCount: 0, createdAt: ts(100), ...o } });
const person = (name: string, o: object = {}) => ({ displayName: name, email: `${name}@secret.example`, nativeLanguage: 'de', currentLanguage: 'de', targetLanguages: ['en'], topics: [], ...o });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c', topics: ['Travel'] };
const base = (n: number, extra: Record<string, unknown> = {}, uid: string | null = 'u1') => ({
	sessionUid: uid,
	users: uid ? { u1: { email: 'a@b.c', profile } } : {},
	rooms: Array.from({ length: n }, (_, i) => room(i + 1)),
	practicePosts: [1, 2, 3, 4, 5, 6, 7].map((i) => post(`p${i}`, { createdAt: ts(10 * i), language: 'en' })).concat([post('v1', { textContent: '', audioUrl: 'https://cdn.test/a.m4a', createdAt: ts(5), correctionCount: 3 })]),
	allUsers: { u1: person('Ana'), n1: person('Nina', { nativeLanguage: 'fr', currentLanguage: 'fr' }), n2: person('Noah', { nativeLanguage: 'fr' }), n3: person('Nora', { currentLanguage: 'fr', topics: ['Travel'] }), n4: person('Nils', { currentLanguage: 'fr' }), n5: person('Nell', { topics: ['Travel'] }), n6: person('Nico', { lessonsCompleted: 40 }), n7: person('Nadia') },
	...extra
});
const feed = (page: Page) => page.locator('[data-testid="rm-list"] > li').evaluateAll((els) => els.map((e) => (['games', 'practice', 'people'].find((k) => e.querySelector(`[data-testid="${k}-row"]`)) ?? 'room')));
const R = 'room';

test.describe('/speak feed sections', () => {
	test('with enough rooms: games after 2, Help Others after 5, People after 8', async ({ page }) => {
		await seedFake(page, base(10));
		await page.goto('/speak');
		await expect(page.getByTestId('people-row')).toBeVisible();
		await expect(page.getByTestId('practice-row')).toBeVisible();
		await expect(page.getByTestId('games-row')).toBeVisible();
		expect(await feed(page)).toEqual([R, R, 'games', R, R, R, 'practice', R, R, R, 'people', R, R]);
	});
	test('with fewer rooms the sections follow the last room in order; with none they follow the empty message', async ({ page }) => {
		await seedFake(page, base(4));
		await page.goto('/speak');
		await expect(page.getByTestId('people-row')).toBeVisible();
		expect(await feed(page)).toEqual([R, R, 'games', R, R, 'practice', 'people']);
		await seedFake(page, base(0));
		await page.goto('/speak');
		await expect(page.getByTestId('rm-empty')).toBeVisible();
		await expect(page.getByTestId('people-row')).toBeVisible();
		const order = await page.locator('[data-testid="games-row"],[data-testid="practice-row"],[data-testid="people-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
		expect(order).toEqual(['games-row', 'practice-row', 'people-row']);
	});
	test('Help Others: the 5 newest posts, header links to /practice, a voice note plays and counts corrections', async ({ page }) => {
		await seedFake(page, base(3));
		await page.goto('/speak');
		await expect(page.getByTestId('pv-post')).toHaveCount(5);
		await expect(page.getByTestId('pv-all')).toHaveAttribute('href', '/practice');
		await expect(page.getByTestId('pv-all')).toContainText('Help Others');
		await expect(page.getByTestId('pv-post').first()).toContainText('Listen to this learner’s recording.');
		await expect(page.getByTestId('pv-post').first().locator('audio')).toHaveAttribute('src', 'https://cdn.test/a.m4a');
		await expect(page.getByTestId('pv-post').first()).toContainText('3 Corrections');
		await expect(page.getByTestId('pv-post').nth(1)).toContainText('Text p1');
	});
	test('Help Others with no posts says so', async ({ page }) => {
		await seedFake(page, base(3, { practicePosts: [] }));
		await page.goto('/speak');
		await expect(page.getByTestId('pv-empty')).toHaveText('No practice posts to show right now.');
	});
	test('People: the 5 best partners by score, profile link, Follow works, header links to /people', async ({ page }) => {
		await seedFake(page, base(3));
		await page.goto('/speak');
		const list = page.getByTestId('pe-list');
		await expect(list.getByTestId('pp-name')).toHaveText(['Nina', 'Noah', 'Nora', 'Nils', 'Nico']);
		await expect(list.getByTestId('pp-name').first()).toHaveAttribute('href', '/profile-details/n1');
		await expect(page.getByTestId('pe-all')).toHaveAttribute('href', '/people');
		await list.getByTestId('pp-follow').first().click();
		await expect(list.getByTestId('pp-follow').first()).toHaveAttribute('aria-pressed', 'true');
		expect(await page.content()).not.toMatch(/@secret\.example/);
	});
	test('the header names the language; guests get Popular suggestions and no sections', async ({ page }) => {
		await seedFake(page, base(3));
		await page.goto('/speak');
		await expect(page.getByTestId('rm-suggestions')).toContainText('French suggestions');
		await seedFake(page, base(3, {}, null));
		await page.goto('/speak');
		await expect(page.getByTestId('rm-suggestions')).toContainText('Popular suggestions');
		await expect(page.getByTestId('rm-room')).toHaveCount(3);
		await page.waitForTimeout(400);
		await expect(page.getByTestId('practice-row')).toHaveCount(0);
		await expect(page.getByTestId('people-row')).toHaveCount(0);
	});
	test('axe is clean with all sections; keyboard reaches the header links', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base(10));
		await page.goto('/speak');
		await expect(page.getByTestId('pe-list')).toBeVisible();
		await expect(page.getByTestId('pv-list')).toBeVisible();
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.getByTestId('pv-all').focus();
		await expect(page.getByTestId('pv-all')).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/practice$/);
	});
});
