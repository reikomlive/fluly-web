import { expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const fake = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__flulyFake);
const seed = (extra: Record<string, unknown> = {}) => ({
	sessionUid: 'u1',
	users: { u1: { email: 'a@b.c', profile } },
	playlistDocs: {
		'u1/p1': { name: 'Morning', language: 'fr', kind: 'custom', lessonIds: ['a', 'b'] },
		'u1/p2': { name: 'Evening', language: 'fr', lessonIds: ['c'] },
		'u1/p3': { name: 'Espanol', language: 'es', lessonIds: [] }
	},
	...extra
});
test.beforeEach(async ({ page }) => {
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 0, pageSize: 50, sections: {} } }));
});

test.describe('Library playlists: rename and delete', () => {
	test('more than 50 playlists of the language are all listed (no cut at one page)', async ({ page }) => {
		const playlistDocs: Record<string, unknown> = {};
		for (let i = 0; i < 60; i++) playlistDocs[`u1/p${String(i).padStart(2, '0')}`] = { name: `List ${i}`, language: 'fr', lessonIds: [] };
		await seedFake(page, seed({ playlistDocs }));
		await page.goto('/library');
		await expect(page.getByTestId('playlists').getByRole('link')).toHaveCount(60);
	});

	test('lists this language\'s playlists with their size and renames one', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/library');
		const list = page.getByTestId('playlists');
		await expect(list.getByRole('link')).toHaveText(['Morning', 'Evening']);
		await expect(list).toContainText('2 lessons');
		await expect(list).toContainText('1 lesson');
		await expect(list).not.toContainText('Espanol');
		await list.getByRole('button', { name: 'Options for Morning' }).click();
		await page.getByTestId('playlist-rename').click();
		await expect(page.getByTestId('playlist-name')).toBeFocused();
		await expect(page.getByTestId('playlist-name')).toHaveValue('Morning');
		await page.getByTestId('playlist-name').fill('  Breakfast  ');
		await page.getByTestId('playlist-save').click();
		await expect(list.getByRole('link').first()).toHaveText('Breakfast');
		expect((await fake(page)).playlistWrites).toEqual([{ op: 'rename', uid: 'u1', playlistId: 'p1', name: 'Breakfast' }]);
		await expect(list.getByRole('button', { name: 'Options for Breakfast' })).toBeFocused();
	});

	test('an empty name writes nothing', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/library');
		await page.getByRole('button', { name: 'Options for Morning' }).click();
		await page.getByTestId('playlist-rename').click();
		await page.getByTestId('playlist-name').fill('   ');
		await page.getByTestId('playlist-save').click();
		await expect(page.getByTestId('playlist-rename-dialog')).toHaveCount(0);
		expect((await fake(page)).playlistWrites).toEqual([]);
	});

	test('delete asks first, says the lessons stay, and removes only the playlist', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/library');
		await page.getByRole('button', { name: 'Options for Evening' }).click();
		await page.getByTestId('playlist-delete').click();
		await expect(page.getByTestId('playlist-delete-dialog')).toContainText('The lessons inside will not be deleted.');
		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect(page.getByTestId('playlists').getByRole('link')).toHaveCount(2);
		await page.getByRole('button', { name: 'Options for Evening' }).click();
		await page.getByTestId('playlist-delete').click();
		await page.getByTestId('playlist-delete-confirm').click();
		await expect(page.getByTestId('playlists').getByRole('link')).toHaveText(['Morning']);
		expect((await fake(page)).playlistWrites).toEqual([{ op: 'delete', uid: 'u1', playlistId: 'p2' }]);
	});

	test('a refused write shows a message and keeps the dialog', async ({ page }) => {
		await seedFake(page, seed({ playlistWritesFail: true }));
		await page.goto('/library');
		await page.getByRole('button', { name: 'Options for Morning' }).click();
		await page.getByTestId('playlist-delete').click();
		await page.getByTestId('playlist-delete-confirm').click();
		await expect(page.getByTestId('playlist-delete-dialog').getByRole('alert')).toContainText('Could not update the playlist');
		await expect(page.getByTestId('playlists').getByRole('link')).toHaveCount(2);
	});

	test('axe finds nothing, the menu is reachable by keyboard, and nothing overflows at 360px', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 740 });
		await seedFake(page, seed());
		await page.goto('/library');
		await expect(page.getByTestId('playlists')).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.getByRole('button', { name: 'Options for Morning' }).focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('playlist-rename')).toBeVisible();
		await page.waitForTimeout(500); // the dialog's entrance animation
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.keyboard.press('Escape');
		await expect(page.getByRole('button', { name: 'Options for Morning' })).toBeFocused();
	});
});
