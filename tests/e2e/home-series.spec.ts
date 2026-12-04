import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

const card = (id: string, difficulty: string, owner: string, extra: Record<string, unknown> = {}) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner, imageUrl: null, difficulty, genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z',
	createdAtKind: 'string', mediaKind: 'none', ...extra
});
type Card = ReturnType<typeof card>;
const video = (id: string, extra: Record<string, unknown> = {}) => card(id, 'A1', 'system_native', { type: 'video', mediaKind: 'video', ...extra });
const SEC: Record<string, string> = { system_course: 'guided', system_podcast: 'audio', system_storybooks: 'stories', system_native: 'native' };
const sec = (c: Card) => SEC[c.owner] ?? 'other';
const profile = { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };

async function mockCatalog(page: Page, pool: Card[]) {
	const sections: Record<string, { count: number; pages: number }> = {};
	for (const c of pool) (sections[sec(c)] ??= { count: 0, pages: 0 }).count++;
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: pool.length, pageSize: 50, sections } }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: pool }));
	await page.route('**/catalog/cards/fr/pool-words.json', (r) => r.fulfill({ json: {} }));
	await page.route('**/catalog/cards/fr/*/head.json', (r) => r.fulfill({ json: pool.filter((c) => sec(c) === r.request().url().split('/').at(-2)) }));
	await page.route(/\/catalog\/cards\/fr\/\w+\/\d+\.json$/, (r) => r.fulfill({ json: [] }));
}
const SERIES = { seriesId: 'chan1', seriesTitle: 'Chaîne Un' };
const pool = [
	video('ep2', { ...SERIES, seriesIndex: 2, title: 'Lesson ep2' }),
	video('ep1', { ...SERIES, seriesIndex: 1, title: 'Lesson ep1' }),
	video('ep3', { ...SERIES, seriesIndex: 3, title: 'Lesson ep3' }),
	video('solo', { seriesId: 'chan2', seriesTitle: 'Chaîne Deux', seriesIndex: 1 }),
	video('plain'),
	card('pod1', 'A1', 'system_podcast', { type: 'audio', mediaKind: 'audio', seriesId: 'pod', seriesTitle: 'Podcast', seriesIndex: 1 }),
	card('pod2', 'A1', 'system_podcast', { type: 'audio', mediaKind: 'audio', seriesId: 'pod', seriesTitle: 'Podcast', seriesIndex: 2 })
];

test.describe('Series episodes sheet', () => {
	test.beforeEach(async ({ page }) => {
		await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204 }));
		await mockCatalog(page, pool);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
	});
	const cardOf = (page: Page, id: string) => page.locator(`a[data-testid="lesson-card"][href="/lesson/${id}"]`).first();

	test('a video series card opens the episodes in order, the tapped one highlighted; an episode opens its lesson', async ({ page }) => {
		await page.goto('/home');
		const row = page.getByTestId('row-native');
		const ep2 = row.locator('a[data-testid="lesson-card"][href="/lesson/ep2"]');
		await expect(ep2.getByTestId('series-badge')).toHaveText('Part 2');
		await ep2.click();
		const sheet = page.getByTestId('series-sheet');
		await expect(sheet).toBeVisible();
		await expect(page).toHaveURL(/\/home$/);
		await expect(sheet.getByRole('heading', { name: 'Chaîne Un' })).toBeVisible();
		await expect(page.getByTestId('series-count')).toHaveText('3 videos');
		await expect(sheet.getByTestId('series-episode')).toHaveText(['Part 1: Lesson ep1', 'Part 2: Lesson ep2', 'Part 3: Lesson ep3']);
		await expect(sheet.locator('[aria-current="true"]')).toHaveText('Part 2: Lesson ep2');
		await sheet.getByTestId('series-episode').nth(2).click();
		await expect(page).toHaveURL(/\/lesson\/ep3$/);
	});

	test('Escape closes the sheet and focus returns to the card; the keyboard opens it with Enter', async ({ page }) => {
		await page.goto('/home');
		// Immersion shows one card per series: the first loaded episode, ep2
		const ep1 = page.getByTestId('row-native').locator('a[data-testid="lesson-card"][href="/lesson/ep2"]');
		await expect(ep1).toBeVisible();
		await ep1.focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('series-sheet')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('series-sheet')).toHaveCount(0);
		await expect(ep1).toBeFocused();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => v.id)).toEqual([]);
	});

	test('a single episode, a plain video and an audio series go straight to the lesson; a modified click keeps the link', async ({ page }) => {
		await page.goto('/home');
		await expect(cardOf(page, 'plain')).toBeVisible();
		await expect(cardOf(page, 'solo').getByTestId('series-badge')).toBeVisible();
		await expect(page.getByTestId('row-native').locator('a[data-testid="lesson-card"]')).toHaveCount(3); // Immersion: one card for the three episodes, plus solo and plain
		await expect(cardOf(page, 'plain').getByTestId('series-badge')).toHaveCount(0);
		await expect(cardOf(page, 'pod1').getByTestId('series-badge')).toHaveCount(0);
		await cardOf(page, 'solo').click();
		await expect(page).toHaveURL(/\/lesson\/solo$/);
		await expect(page.getByTestId('series-sheet')).toHaveCount(0);
		await page.goBack();
		await cardOf(page, 'pod1').click();
		await expect(page).toHaveURL(/\/lesson\/pod1$/);
		await page.goBack();
		const popup = page.context().waitForEvent('page');
		await page.getByTestId('row-native').locator('a[data-testid="lesson-card"][href="/lesson/ep2"]').click({ modifiers: ['ControlOrMeta'] });
		expect((await popup).url()).toContain('/lesson/ep2');
		await expect(page.getByTestId('series-sheet')).toHaveCount(0);
	});

	test('the sheet opens from the Recommended videos row and from the See all list too', async ({ page }) => {
		await page.goto('/home');
		await page.getByTestId('row-videos').locator('a[data-testid="lesson-card"][href^="/lesson/ep"]').first().click();
		await expect(page.getByTestId('series-sheet')).toBeVisible();
		await page.keyboard.press('Escape');
		await page.goto('/home?videos=recommended');
		await page.getByTestId('rv-list').locator('a[data-testid="lesson-card"][href^="/lesson/ep"]').first().click();
		await expect(page.getByTestId('series-count')).toHaveText('3 videos');
	});
});
