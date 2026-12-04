import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

const card = (id: string, difficulty: string, extra: Record<string, unknown> = {}) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'video', owner: 'system_course', imageUrl: null, difficulty, genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z',
	createdAtKind: 'string', mediaKind: 'video', ...extra
});
type Card = ReturnType<typeof card>;
const profile = { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const own = (id: string) => ({ id, userId: 'u1', title: `Mine ${id}`, language: 'fr', type: 'text', content: 'Le chat dort.', sentences: ['Le chat dort.'], createdAt: '2026-02-01T00:00:00.000Z', isFavorite: false, isLocal: false, isPublic: false });

/** Guided lessons in pages of fifty; every request for a page is recorded. */
async function mockGuided(page: Page, guided: Card[], requested: string[] = []) {
	const pages = Math.ceil(guided.length / 50);
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: guided.length, pageSize: 50, sections: { guided: { count: guided.length, pages } } } }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: guided.slice(0, 20) }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: guided }));
	await page.route('**/catalog/cards/fr/pool-words.json', (r) => r.fulfill({ json: {} }));
	await page.route('**/catalog/cards/fr/guided/head.json', (r) => r.fulfill({ json: guided.slice(0, 12) }));
	await page.route(/\/catalog\/cards\/fr\/guided\/\d+\.json$/, (r) => {
		const n = Number(/(\d+)\.json$/.exec(r.request().url())![1]);
		requested.push(`guided/${n}`);
		return r.fulfill({ json: guided.slice((n - 1) * 50, n * 50) });
	});
}
const cards = (page: Page) => page.getByTestId('row-guided').getByTestId('lesson-card');
const signedIn = { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } };

test.describe('Home: Guided courses level tabs', () => {
	test('All, Beginner, Intermediate, Advanced and Imported; a level tab keeps that level only, a series once', async ({ page }) => {
		const guided = [
			card('b1', 'beginner'), card('i1', 'intermediate'), card('a1', 'advanced'), card('b2', 'beginner'),
			card('s1', 'beginner', { seriesId: 'chan', seriesTitle: 'Chaîne', seriesIndex: 1 }), card('s2', 'beginner', { seriesId: 'chan', seriesTitle: 'Chaîne', seriesIndex: 2 })
		];
		await mockGuided(page, guided);
		await seedFake(page, signedIn);
		await page.goto('/home');
		await expect(page.getByRole('tab')).toHaveText(['All', 'Beginner', 'Intermediate', 'Advanced', 'Imported']);
		await expect(page.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
		await expect(cards(page)).toHaveCount(5); // six lessons, the two of the series shown once
		await page.getByRole('tab', { name: 'Beginner' }).click();
		await expect(page.getByRole('tab', { name: 'Beginner' })).toHaveAttribute('aria-selected', 'true');
		await expect(cards(page)).toHaveCount(3);
		await expect(cards(page).first()).toContainText('Lesson b1');
		await page.getByRole('tab', { name: 'Intermediate' }).click();
		await expect(cards(page)).toHaveText([/Lesson i1/]);
		await page.getByRole('tab', { name: 'Advanced' }).click();
		await expect(cards(page)).toHaveText([/Lesson a1/]);
	});

	test('a tab that is short on lessons loads the next catalog pages until it has some or the catalog ends', async ({ page }) => {
		// 120 lessons: only the last page has an advanced one
		const guided = Array.from({ length: 120 }, (_, i) => card(`g${String(i).padStart(3, '0')}`, i === 110 ? 'advanced' : i % 2 ? 'beginner' : 'intermediate'));
		const requested: string[] = [];
		await mockGuided(page, guided, requested);
		await seedFake(page, signedIn);
		await page.goto('/home');
		await expect(cards(page).first()).toBeVisible();
		await page.getByRole('tab', { name: 'Advanced' }).click();
		await expect(cards(page)).toHaveText([/Lesson g110/]);
		expect(requested.sort()).toEqual(['guided/1', 'guided/2', 'guided/3']);
		await page.getByRole('tab', { name: 'All' }).click();
		await expect.poll(() => cards(page).count()).toBe(120);
		expect(new Set(await cards(page).allTextContents()).size).toBe(120);
	});

	test('All pages sideways: the next page loads when the end of the row is near', async ({ page }) => {
		const guided = Array.from({ length: 70 }, (_, i) => card(`g${String(i).padStart(2, '0')}`, 'beginner'));
		const requested: string[] = [];
		await mockGuided(page, guided, requested);
		await seedFake(page, signedIn);
		await page.goto('/home');
		await expect(cards(page)).toHaveCount(12);
		for (let i = 0; i < 8; i++) {
			await page.getByTestId('row-guided').evaluate((el) => (el.scrollLeft = el.scrollWidth));
			await page.waitForTimeout(100);
		}
		await expect.poll(() => cards(page).count()).toBe(70);
		expect(requested.sort()).toEqual(['guided/1', 'guided/2']);
	});

	test('Imported shows the person\'s own lessons for this language; a guest has none', async ({ page }) => {
		await mockGuided(page, [card('b1', 'beginner')]);
		await seedFake(page, { ...signedIn, userLessons: { imp: own('imp'), other: { ...own('other'), language: 'es' } } });
		await page.goto('/home');
		await page.getByRole('tab', { name: 'Imported' }).click();
		await expect(cards(page)).toHaveText([/Mine imp/]);
		await page.getByRole('tab', { name: 'All' }).click();
		await expect(cards(page)).toHaveText([/Lesson b1/]);
	});

	test('a guest sees an empty Imported tab with a message', async ({ page }) => {
		await mockGuided(page, [card('b1', 'beginner')]);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/home');
		await page.getByRole('tab', { name: 'Imported' }).click();
		await expect(page.getByTestId('guided-none')).toHaveText('No lessons here yet.');
	});

	test('the arrow keys move between the tabs, and the section has no accessibility violations', async ({ page }) => {
		await mockGuided(page, [card('b1', 'beginner'), card('i1', 'intermediate')]);
		await seedFake(page, signedIn);
		await page.goto('/home');
		await page.getByRole('tab', { name: 'All' }).focus();
		await page.keyboard.press('ArrowRight');
		await expect(page.getByRole('tab', { name: 'Beginner' })).toBeFocused();
		await expect(page.getByRole('tab', { name: 'Beginner' })).toHaveAttribute('aria-selected', 'true');
		await expect(cards(page)).toHaveText([/Lesson b1/]);
		await page.keyboard.press('ArrowLeft');
		await expect(page.getByRole('tab', { name: 'All' })).toBeFocused();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => v.id)).toEqual([]);
	});
});
