import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

const card = (id: string, title: string) => ({
	id, title, language: 'fr', type: 'text', owner: 'system_storybooks', imageUrl: null, difficulty: 'A1', genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z',
	createdAtKind: 'string', mediaKind: 'none', sample: 'bonjour'
});
const remoteDoc = (id: string, title: string) => ({ id, data: { userId: 'system', title, language: 'fr', type: 'text', content: 'Le chat dort.', sentences: ['Le chat dort.'], createdAt: '2026-01-01T00:00:00.000Z' } });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };

async function mockCards(page: Page, cards: ReturnType<typeof card>[]) {
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: cards.length, pageSize: 50, sections: { stories: { count: cards.length, pages: 1 } } } }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: cards }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: cards }));
	await page.route('**/catalog/cards/fr/stories/head.json', (r) => r.fulfill({ json: cards }));
}
const guest = (page: Page) =>
	page.addInitScript(() => {
		localStorage.setItem('flutter.guest_language_code', '"fr"');
		localStorage.setItem('flutter.guest_level_fr', '"A1"');
	});
const searches = (page: Page) => page.evaluate(() => (window as any).__flulyFake.systemSearches as string[]);

test.describe('lesson search over every lesson of the language', () => {
	test('a lesson that is in all.json but not in the pool or the section heads is found', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {}, systemSearch: {} });
		await guest(page);
		const pool = [card('p1', 'Chat')];
		const everyLesson = [...pool, ...Array.from({ length: 5 }, (_, i) => card(`groom${i}`, `Groom ${i}`))];
		await mockCards(page, pool);
		await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: everyLesson })); // the later route wins
		await page.goto('/home');
		await page.getByTestId('home-search').click();
		await page.getByTestId('home-search-input').fill('groom');
		await expect(page.getByTestId('search-count')).toHaveText('5 lessons');
		expect(await searches(page)).toEqual([]); // five local hits: no Firestore query
	});
});

test.describe('lesson search: Firestore fallback', () => {
	test('guest: under five local hits the system lessons are added after the local ones, without repeats', async ({ page }) => {
		await seedFake(page, {
			sessionUid: null, users: {},
			systemSearch: { 'chat': { docs: [remoteDoc('remote_chat', 'Chat remote'), remoteDoc('loc_chat', 'Chat local')] } }
		});
		await guest(page);
		await mockCards(page, [card('loc_chat', 'Chat local'), card('other', 'Dog')]);
		await page.goto('/home');
		await page.getByTestId('home-search').click();
		await page.getByTestId('home-search-input').fill('chat');
		const cards = page.getByTestId('search-results').getByTestId('lesson-card');
		await expect(cards).toHaveText([/Chat local/, /Chat remote/]);
		await expect(cards.nth(1)).toHaveAttribute('href', '/lesson/remote_chat');
		await expect(page.getByTestId('search-count')).toHaveText('2 lessons');
		expect(await searches(page)).toEqual(['chat']);
		// the home header's own buttons are outside this feature: check the search bar and the results
		const a11y = await new AxeBuilder({ page }).analyze();
		expect(a11y.violations).toEqual([]);
	});

	test('five or more local hits do not query Firestore, and one character does not either', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {}, systemSearch: { chat: { docs: [remoteDoc('remote_chat', 'Chat remote')] } } });
		await guest(page);
		await mockCards(page, [1, 2, 3, 4, 5].map((n) => card(`c${n}`, `Chat ${n}`)));
		await page.goto('/home');
		await page.getByTestId('home-search').click();
		await page.getByTestId('home-search-input').fill('c');
		await expect(page.getByTestId('search-results').getByTestId('lesson-card')).toHaveCount(5);
		await page.getByTestId('home-search-input').fill('chat');
		await expect(page.getByTestId('search-results').getByTestId('lesson-card')).toHaveCount(5);
		await page.waitForTimeout(600);
		await expect(page.getByText('Chat remote')).toHaveCount(0);
		expect(await searches(page)).toEqual([]);
	});

	test('a slow answer for an older query is ignored', async ({ page }) => {
		await seedFake(page, {
			sessionUid: null, users: {},
			systemSearch: {
				'ca': { delayMs: 1500, docs: [remoteDoc('old', 'Stale result')] },
				'cat': { docs: [remoteDoc('new', 'Fresh cat')] }
			}
		});
		await guest(page);
		await mockCards(page, [card('x', 'Dog')]);
		await page.goto('/home');
		await page.getByTestId('home-search').click();
		const input = page.getByTestId('home-search-input');
		await input.fill('ca');
		await expect.poll(() => searches(page)).toEqual(['ca']);
		await input.fill('cat');
		await expect(page.getByTestId('search-results').getByTestId('lesson-card')).toHaveText([/Fresh cat/]);
		await page.waitForTimeout(1800);
		await expect(page.getByText('Stale result')).toHaveCount(0);
		await expect(page.getByTestId('search-results').getByTestId('lesson-card')).toHaveCount(1);
	});

	test('typing quickly asks once, after the pause', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {}, systemSearch: { chat: { docs: [] } } });
		await guest(page);
		await mockCards(page, [card('x', 'Dog')]);
		await page.goto('/home');
		await page.getByTestId('home-search').click();
		await page.getByTestId('home-search-input').pressSequentially('chat', { delay: 40 });
		await expect(page.getByTestId('search-none')).toBeVisible();
		expect(await searches(page)).toEqual(['chat']);
	});
});

test.describe('Library search', () => {
	const own = (id: string, over: Record<string, unknown> = {}) => ({
		id, userId: 'u1', title: `Mine ${id}`, language: 'fr', type: 'text', content: 'Le chat dort.', sentences: ['Le chat dort.'],
		createdAt: '2026-02-01T00:00:00.000Z', isFavorite: false, isLocal: false, isPublic: false, ...over
	});
	test('searches my lessons by title or genre, then adds system lessons', async ({ page }) => {
		await seedFake(page, {
			sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } },
			userLessons: { one: own('one', { title: 'Garden walk' }), two: own('two', { title: 'Other', genre: 'garden' }), three: own('three', { title: 'Zebra' }) },
			systemSearch: { garden: { docs: [remoteDoc('sys_garden', 'Garden song')] } }
		});
		await mockCards(page, []);
		await page.goto('/library');
		const input = page.getByRole('searchbox', { name: 'Search library' });
		await expect(input).toBeVisible();
		await input.fill('garden');
		const cards = page.getByTestId('library-search-results').getByTestId('lesson-card');
		await expect(cards).toHaveText([/Garden walk/, /Other/, /Garden song/]);
		await expect(page.getByTestId('library-search-count')).toHaveText('3 lessons');
		await expect(page.getByTestId('own-imported')).toHaveCount(0);
		const a11y = await new AxeBuilder({ page }).analyze();
		expect(a11y.violations).toEqual([]);
		await input.fill('');
		await expect(page.getByTestId('own-imported')).toBeVisible();
	});
});
