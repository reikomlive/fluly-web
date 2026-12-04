import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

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
const seed = {
	sessionUid: 'u1',
	users: { u1: { email: 'a@b.c', profile: { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' } } } }
};

test.describe('Download the app (phones)', () => {
	test('a phone sees the Android download link; a desktop window does not', async ({ page }) => {
		await seedFake(page, seed);
		await mock(page);
		await page.setViewportSize({ width: 390, height: 800 });
		await page.goto('/home');
		const link = page.getByTestId('home-get-app');
		await expect(link).toBeVisible();
		await expect(link).toContainText('Download for Android');
		await expect(link).toHaveAttribute('href', 'https://github.com/reikomlive/download-fluly/releases/latest/download/Fluly-arm64-v8a-release.apk');
		await page.setViewportSize({ width: 1280, height: 800 });
		await expect(link).toBeHidden();
	});
	test('axe is clean with the button on a phone', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed);
		await mock(page);
		await page.setViewportSize({ width: 390, height: 800 });
		await page.goto('/home');
		await expect(page.getByTestId('home-get-app')).toBeVisible();
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const r = await new AxeBuilder({ page }).include('[data-testid="home-get-app"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
