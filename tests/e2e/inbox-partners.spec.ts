import { expect } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c', topics: ['Travel'] };
const ts = (secAgo: number) => ({ seconds: Math.floor(Date.now() / 1000) - secAgo, nanoseconds: 0 });
const person = (name: string, o: object = {}) => ({ displayName: name, email: `${name}@secret.example`, nativeLanguage: 'de', currentLanguage: 'de', targetLanguages: ['en'], topics: [], ...o });
const complete = { photoUrl: 'https://img.test/me.png', bio: 'Hello' };
const allUsers = {
	u1: person('Ana'),
	bob: person('Bob', { nativeLanguage: 'fr' }),
	bad: person('Blocked Bea', { nativeLanguage: 'fr' }),
	n1: person('Nina', { nativeLanguage: 'fr', currentLanguage: 'fr' }),
	n2: person('Noah', { nativeLanguage: 'fr' }),
	n3: person('Nora', { currentLanguage: 'fr', topics: ['Travel'] }),
	n4: person('Nils', { currentLanguage: 'fr' }),
	n5: person('Nell', { topics: ['Travel'] }),
	n6: person('Nico', { lessonsCompleted: 40 }),
	n7: person('Nadia')
};
const chats = [{ id: 'bob_u1', data: { participants: ['u1', 'bob'], lastMessage: 'Salut', lastMessageTime: ts(60), lastSenderId: 'bob', isRead: true, unreadCount: 0, participantData: { u1: { name: 'Ana', photo: null }, bob: { name: 'Bob', photo: null } } } }];
const seed = (doc: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, doc: { blockedUsers: ['bad'], ...doc } } } }, allUsers, chats, ...extra });

test.describe('/inbox recommended practice partners', () => {
	test('the top 5 by score, without me, blocked people and people I already chat with', async ({ page }) => {
		await seedFake(page, seed(complete));
		await page.goto('/inbox');
		const list = page.getByTestId('ib-rec-list');
		await expect(list.getByTestId('pp-name')).toHaveText(['Nina', 'Noah', 'Nora', 'Nils', 'Nico']);
		await expect(page.getByTestId('ib-rec')).not.toContainText('Bob');
		await expect(page.getByTestId('ib-rec')).not.toContainText('Blocked Bea');
		await expect(page.getByTestId('ib-rec')).not.toContainText('Ana');
		await expect(page.getByTestId('ib-complete')).toHaveCount(0);
		await expect(page.getByRole('heading', { name: 'Find Practice Partners' })).toBeVisible();
		expect(await page.content()).not.toMatch(/@secret\.example/);
	});

	test('a person opens the profile; Message starts the chat; See all, Explore and the header icon go to /people', async ({ page }) => {
		await seedFake(page, seed(complete));
		await page.goto('/inbox');
		const first = page.getByTestId('ib-rec-list').getByTestId('pp-card').first();
		await expect(first.getByTestId('pp-name')).toHaveAttribute('href', '/profile-details/n1');
		await expect(first.getByTestId('pp-message')).toHaveAttribute('href', '/inbox?with=n1');
		await expect(page.getByTestId('ib-rec-all')).toHaveAttribute('href', '/people');
		await expect(page.getByTestId('ib-rec-explore')).toHaveAttribute('href', '/people');
		await expect(page.getByTestId('ib-people')).toHaveAttribute('href', '/people');
		await page.getByTestId('ib-rec-explore').click();
		await expect(page).toHaveURL(/\/people$/);
	});

	test('the Complete your profile card shows without a photo or bio and links to /edit_profile', async ({ page }) => {
		await seedFake(page, seed({ bio: 'Hello' }));
		await page.goto('/inbox');
		await expect(page.getByTestId('ib-complete')).toHaveAttribute('href', '/edit_profile');
		await expect(page.getByTestId('ib-rec-list').getByTestId('pp-card')).toHaveCount(5);
		await page.goto('/inbox');
		await seedFake(page, seed({ photoUrl: 'https://img.test/me.png' }));
		await page.goto('/inbox');
		await expect(page.getByTestId('ib-complete')).toBeVisible();
	});

	test('with no one to suggest and a complete profile nothing is shown; with an incomplete profile only the card', async ({ page }) => {
		await seedFake(page, seed(complete, { allUsers: { u1: person('Ana'), bob: person('Bob') } }));
		await page.goto('/inbox');
		await expect(page.getByTestId('ib-list')).toBeVisible();
		await expect(page.getByTestId('ib-conv')).toHaveCount(1);
		await expect(page.getByTestId('ib-rec')).toHaveCount(0);
		await seedFake(page, seed({}, { allUsers: { u1: person('Ana'), bob: person('Bob') } }));
		await page.goto('/inbox');
		await expect(page.getByTestId('ib-complete')).toBeVisible();
		await expect(page.getByTestId('ib-rec-list')).toHaveCount(0);
		await expect(page.getByRole('heading', { name: 'Find Practice Partners' })).toHaveCount(0);
	});

	test('with an empty inbox the suggestions follow the empty message; searching hides them', async ({ page }) => {
		await seedFake(page, seed(complete, { chats: [] }));
		await page.goto('/inbox');
		await expect(page.getByTestId('ib-empty')).toBeVisible();
		await expect(page.getByTestId('ib-rec-list').getByTestId('pp-card')).toHaveCount(5);
		await page.getByTestId('ib-search').fill('zzz');
		await expect(page.getByTestId('ib-rec')).toHaveCount(0);
	});

	test('guests see no suggestions and no people icon', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {}, allUsers, chats: [] });
		await page.goto('/inbox');
		await expect(page.getByTestId('ib-guest')).toBeVisible();
		await expect(page.getByTestId('ib-rec')).toHaveCount(0);
		await expect(page.getByTestId('ib-people')).toHaveCount(0);
	});

	test('keyboard: the header icon and the section links are reachable; axe finds no WCAG A/AA violations', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed({}));
		await page.goto('/inbox');
		await expect(page.getByTestId('ib-rec-list').getByTestId('pp-card')).toHaveCount(5);
		await page.getByTestId('ib-people').focus();
		await expect(page.getByTestId('ib-people')).toBeFocused();
		await page.getByTestId('ib-complete').focus();
		await expect(page.getByTestId('ib-complete')).toBeFocused();
		await page.getByTestId('ib-rec-all').focus();
		await expect(page.getByTestId('ib-rec-all')).toBeFocused();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
