import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

// Wednesday 2 December 2026, 10:00 UTC (the browser clock is frozen to it).
const NOW = new Date('2026-12-02T10:00:00Z');
const card = (id: string) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner: 'system_storybooks', imageUrl: null, difficulty: 'A1', genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none', sample: 'bonjour'
});
async function mock(page: Page) {
	const cards = [card('a'), card('b')];
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 2, pageSize: 50, sections: { stories: { count: 2, pages: 1 } } } }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: cards }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: cards }));
	await page.route('**/catalog/cards/fr/stories/head.json', (r) => r.fulfill({ json: cards }));
}
const seed = (doc: Record<string, unknown>) => ({
	sessionUid: 'u1',
	users: { u1: { email: 'a@b.c', profile: { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, doc } } }
});

test.describe('your week', () => {
	test('ticks the days the streak covers, counts them and opens the progress screen', async ({ page }) => {
		await page.clock.setFixedTime(NOW);
		await seedFake(page, seed({ streakDays: 2, lastLoginDate: { seconds: Math.floor(NOW.getTime() / 1000), nanoseconds: 0 } }));
		await mock(page);
		await page.goto('/home');
		const week = page.getByTestId('week-card');
		await expect(week.getByTestId('week-count')).toHaveText('2/7 days');
		await expect(page.getByTestId('week-day-0')).toHaveAttribute('data-done', 'false');
		await expect(page.getByTestId('week-day-1')).toHaveAttribute('data-done', 'true');
		await expect(page.getByTestId('week-day-2')).toHaveAttribute('data-done', 'true');
		await expect(page.getByTestId('week-day-3')).toHaveAttribute('data-done', 'false');
		await expect(week.locator('.letter')).toHaveCount(7);
		await week.click();
		await expect(page).toHaveURL(/\/progress$/);
	});

	test('a streak that ended yesterday keeps the days up to yesterday', async ({ page }) => {
		await page.clock.setFixedTime(NOW);
		await seedFake(page, seed({ streakDays: 2, lastLoginDate: { seconds: Math.floor(new Date('2026-12-01T10:00:00Z').getTime() / 1000), nanoseconds: 0 } }));
		await mock(page);
		await page.goto('/home');
		await expect(page.getByTestId('week-count')).toHaveText('2/7 days');
		await expect(page.getByTestId('week-day-0')).toHaveAttribute('data-done', 'true');
		await expect(page.getByTestId('week-day-1')).toHaveAttribute('data-done', 'true');
		await expect(page.getByTestId('week-day-2')).toHaveAttribute('data-done', 'false');
	});

	test('no streak: nothing ticked; guests do not get the row', async ({ page }) => {
		await page.clock.setFixedTime(NOW);
		await seedFake(page, seed({ streakDays: 0 }));
		await mock(page);
		await page.goto('/home');
		await expect(page.getByTestId('week-count')).toHaveText('0/7 days');
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/home');
		await expect(page.getByTestId('words-goal')).toBeVisible();
		await expect(page.getByTestId('week-card')).toHaveCount(0);
	});

	test('accessibility', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await page.clock.setFixedTime(NOW);
		await seedFake(page, seed({ streakDays: 2, lastLoginDate: { seconds: Math.floor(NOW.getTime() / 1000), nanoseconds: 0 } }));
		await mock(page);
		await page.goto('/home');
		await expect(page.getByTestId('week-count')).toHaveText('2/7 days');
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
