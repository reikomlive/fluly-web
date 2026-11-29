import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const base = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana Maria', email: 'a@b.c', topics: ['travel'] };
const card = (name: string, extra: object = {}) => ({ displayName: name, xp: 10, email: `${name}@secret.example`, city: 'Hidden', currentLanguage: 'fr', nativeLanguage: 'en', topics: [], lessonsCompleted: 0, ...extra });
const word = (w: string, learnedAt: string) => ({ word: w, baseForm: w, language: 'fr', translation: 'tr', status: 2, timesEncountered: 1, reviewCount: 1, stability: 2, difficulty: 5, lastReviewed: '2026-01-01T00:00:00.000Z', createdAt: '2025-12-01T00:00:00.000Z', learnedAt, userId: 'u1' });

test.describe('/journey', () => {
	test('a guest sees the progress kept on this device', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/journey');
		await expect(page.getByTestId('jr-guest-warning')).toBeVisible();
		await expect(page.getByTestId('jr-guest-empty')).toBeVisible();
	});

	test("a guest after sign-out does not see the previous account's streak", async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => {
			localStorage.setItem('flutter.guest_language_code', '"fr"');
			localStorage.setItem('flutter.streak_days', '8');
			localStorage.setItem('flutter.streak_days_owner', '"u1"');
			localStorage.setItem('flutter.guest_learning_journal_v2', JSON.stringify(JSON.stringify({ schemaVersion: 2, createdAt: '2026-01-01T00:00:00Z', lastActive: null, lastLanguage: 'fr', xp: 5, listeningSeconds: 0, lessons: { a: { completed: true } }, words: {}, events: [] })));
		});
		await page.goto('/journey');
		await expect(page.getByTestId('jr-g-xp')).toHaveText('5');
		await expect(page.getByTestId('jr-g-streak')).toHaveText('0');
	});

	test('a guest with progress sees its numbers', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => {
			localStorage.setItem('flutter.guest_language_code', '"fr"');
			localStorage.setItem('flutter.guest_learning_journal_v2', JSON.stringify(JSON.stringify({ schemaVersion: 2, createdAt: '2026-01-01T00:00:00Z', lastActive: null, lastLanguage: 'fr', xp: 75, listeningSeconds: 0, lessons: { a: { completed: true }, b: { completed: false } }, words: { 'fr:x': { id: 'x' } }, events: [] })));
		});
		await page.goto('/journey');
		await expect(page.getByTestId('jr-g-opened')).toHaveText('2');
		await expect(page.getByTestId('jr-g-completed')).toHaveText('1');
		await expect(page.getByTestId('jr-g-words')).toHaveText('1');
		await expect(page.getByTestId('jr-g-xp')).toHaveText('75');
	});

	test('signed in: greeting, streak and xp, weekly quests, friends and ranked recommendations from public cards only', async ({ page }) => {
		const recent = new Date(Date.now() - 2 * 86400000).toISOString();
		const old = new Date(Date.now() - 20 * 86400000).toISOString();
		await seedFake(page, {
			sessionUid: 'u1',
			users: { u1: { email: 'a@b.c', profile: { ...base, doc: { xp: 1234, streakDays: 9, following: ['f1', 'f2'], lessonsCompleted: 2 } } } },
			vocab: { u1: { a: word('a', recent), b: word('b', recent), c: word('c', old) } },
			allUsers: {
				f1: card('Friend One'), f2: card('Friend Two'),
				r1: card('Native Nina', { nativeLanguage: 'fr', currentLanguage: 'en', lessonsCompleted: 5 }),
				r2: card('Buddy Ben', { currentLanguage: 'fr', topics: ['travel'] }),
				r3: card('Other Olga', { currentLanguage: 'es' }),
				r4: card(' ', { currentLanguage: 'fr' })
			}
		});
		await page.goto('/journey');
		await expect(page.getByTestId('jr-greeting')).toHaveText(/^Good (morning|afternoon|evening), Ana!$/);
		await expect(page.getByTestId('jr-streak')).toContainText('9');
		await expect(page.getByTestId('jr-xp')).toContainText('1234');
		await page.getByTestId('jr-quests').locator('summary').click();
		await expect(page.getByTestId('jr-quest-vocabulary')).toContainText('2/60');
		await expect(page.getByTestId('jr-quest-streak')).toContainText('7/7');
		await expect(page.getByTestId('jr-quest-xp_milestone')).toContainText('34/100');
		await expect(page.getByTestId('jr-friend')).toHaveCount(2);
		// ranked: Native Nina (10 + 0.5) > Buddy Ben (5 + 2) > friends (5 each... shown too: Dart does not remove followed users) > Olga (0); nameless removed
		const names = await page.getByTestId('jr-rec').locator('.n').allInnerTexts();
		expect(names).toEqual(['Native', 'Buddy', 'Friend', 'Friend', 'Other']);
		const html = await page.content();
		expect(html).not.toMatch(/@secret\.example|Hidden/);
	});

	test('follow and unfollow write both documents as UserService does; a refused write is rolled back and explained', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...base, doc: { following: [] } } } }, allUsers: { r1: card('Native Nina', { nativeLanguage: 'fr' }) } });
		await page.goto('/journey');
		const btn = page.getByTestId('jr-follow').first();
		await btn.click();
		await expect(btn).toHaveText('Following');
		expect((await fake(page)).followWrites).toEqual([{ me: 'u1', target: 'r1', follow: true }]);
		await btn.click();
		await expect(btn).toHaveText('Follow');
		expect((await fake(page)).followWrites.at(-1)).toEqual({ me: 'u1', target: 'r1', follow: false });
	});

	test('a follow the rules refuse goes back to "Follow" and says so', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...base, doc: { following: [] } } } }, allUsers: { r1: card('Native Nina') }, followFail: true });
		await page.goto('/journey');
		await page.getByTestId('jr-follow').first().click();
		await expect(page.getByTestId('jr-follow-error')).toBeVisible();
		await expect(page.getByTestId('jr-follow').first()).toHaveText('Follow');
	});

	test('accessibility: axe finds no WCAG A/AA violations', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...base, doc: { following: ['f1'] } } } }, allUsers: { f1: card('Friend One'), r1: card('Native Nina') } });
		await page.goto('/journey');
		await expect(page.getByTestId('jr-rec').first()).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
