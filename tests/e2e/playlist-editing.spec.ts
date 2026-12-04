import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const own = (title: string) => ({ title, language: 'fr', content: 'Un. Deux.', sentences: ['Un.', 'Deux.'] });
const seed = (extra: Record<string, unknown> = {}, ids = ['a', 'ghost', 'b', 'c']) => ({
	sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } },
	playlistDocs: { 'u1/pl1': { name: 'Morning', language: 'fr', lessonIds: ids } },
	ownLessons: { 'u1/a': own('Alpha'), 'u1/b': own('Bravo'), 'u1/c': own('Charlie') },
	...extra
});
const titles = (page: Page) => page.getByTestId('lesson-card').locator('.title').allInnerTexts();
const writes = (page: Page) => page.evaluate(() => (window as any).__flulyFake.playlistWrites);
const stored = (page: Page) => page.evaluate(() => (window as any).__flulyFakeSeed.playlistDocs['u1/pl1'].lessonIds);
const open = async (page: Page, title: string) => {
	await expect(page.getByTestId('pl-options').first()).toBeVisible();
	await page.getByRole('button', { name: new RegExp(`^Playlist item options: ${title}$`) }).click();
	await expect(page.getByTestId('pl-menu')).toBeVisible();
};

test.describe('playlist editing (PlaylistContentSheet)', () => {
	test('the menu moves a lesson and writes the whole order, keeping the id that could not be loaded where it was', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/playlist/pl1');
		await expect(page.getByTestId('lesson-card')).toHaveCount(3);
		expect(await titles(page)).toEqual(['Alpha', 'Bravo', 'Charlie']);
		await open(page, 'Charlie');
		await page.getByTestId('pl-act-top').click();
		expect(await titles(page)).toEqual(['Charlie', 'Alpha', 'Bravo']);
		await expect.poll(() => writes(page)).toEqual([{ op: 'replaceOrder', uid: 'u1', playlistId: 'pl1', lessonIds: ['c', 'ghost', 'a', 'b'] }]);
		await open(page, 'Charlie');
		await page.getByTestId('pl-act-down').click();
		expect(await titles(page)).toEqual(['Alpha', 'Charlie', 'Bravo']);
		await open(page, 'Alpha');
		await page.getByTestId('pl-act-bottom').click();
		expect(await titles(page)).toEqual(['Charlie', 'Bravo', 'Alpha']);
		await open(page, 'Alpha');
		await page.getByTestId('pl-act-up').click();
		expect(await titles(page)).toEqual(['Charlie', 'Alpha', 'Bravo']);
		await expect.poll(async () => (await writes(page)).length).toBe(4);
		expect(await stored(page)).toEqual(['c', 'ghost', 'a', 'b']);
	});

	test('at the edges the move actions are disabled', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/playlist/pl1');
		await open(page, 'Alpha');
		for (const id of ['pl-act-top', 'pl-act-up']) await expect(page.getByTestId(id)).toBeDisabled();
		for (const id of ['pl-act-down', 'pl-act-bottom']) await expect(page.getByTestId(id)).toBeEnabled();
		await page.keyboard.press('Escape');
		await open(page, 'Charlie');
		for (const id of ['pl-act-down', 'pl-act-bottom']) await expect(page.getByTestId(id)).toBeDisabled();
		expect(await writes(page)).toEqual([]);
	});

	test('dragging a lesson onto another moves it to that position', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/playlist/pl1');
		await expect(page.getByTestId('pl-item')).toHaveCount(3);
		await page.getByTestId('pl-item').nth(2).dragTo(page.getByTestId('pl-item').nth(0));
		expect(await titles(page)).toEqual(['Charlie', 'Alpha', 'Bravo']);
		await expect.poll(() => writes(page)).toEqual([{ op: 'replaceOrder', uid: 'u1', playlistId: 'pl1', lessonIds: ['c', 'ghost', 'a', 'b'] }]);
	});

	test('remove asks first: Cancel changes nothing, Remove drops the lesson and sends arrayRemove for that id only', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/playlist/pl1');
		await open(page, 'Bravo');
		await page.getByTestId('pl-act-remove').click();
		await expect(page.getByTestId('pl-confirm')).toContainText('Remove “Bravo” from this playlist?');
		await page.getByTestId('pl-confirm-cancel').click();
		expect(await titles(page)).toEqual(['Alpha', 'Bravo', 'Charlie']);
		expect(await writes(page)).toEqual([]);
		await open(page, 'Bravo');
		await page.getByTestId('pl-act-remove').click();
		await page.getByTestId('pl-confirm-remove').click();
		expect(await titles(page)).toEqual(['Alpha', 'Charlie']);
		await expect(page.getByTestId('pl-count')).toContainText('2');
		await expect.poll(() => writes(page)).toEqual([{ op: 'remove', uid: 'u1', playlistId: 'pl1', lessonId: 'b' }]);
		expect(await stored(page)).toEqual(['a', 'ghost', 'c']);
	});

	test('removing the last visible lesson shows the empty message; the unavailable id stays stored', async ({ page }) => {
		await seedFake(page, seed({}, ['a', 'ghost']));
		await page.goto('/playlist/pl1');
		await open(page, 'Alpha');
		await page.getByTestId('pl-act-remove').click();
		await page.getByTestId('pl-confirm-remove').click();
		await expect(page.getByTestId('pl-empty')).toHaveText('Playlist is empty');
		expect(await stored(page)).toEqual(['ghost']);
	});

	test('a refused write shows the error and puts the list back to what is stored', async ({ page }) => {
		await seedFake(page, seed({ playlistWritesFail: true }));
		await page.goto('/playlist/pl1');
		await open(page, 'Charlie');
		await page.getByTestId('pl-act-top').click();
		await expect(page.getByTestId('pl-error')).toHaveText('Could not update the playlist. Please try again.');
		await expect.poll(() => titles(page)).toEqual(['Alpha', 'Bravo', 'Charlie']);
	});

	test('Play now opens the lesson', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/playlist/pl1');
		await open(page, 'Bravo');
		await page.getByTestId('pl-act-play').click();
		await expect(page).toHaveURL(/\/lesson\/b\?list=pl1(&play=1)?$/);
	});

	test('catalog sections and ?ids= views are read only (no options, no drag)', async ({ page }) => {
		await seedFake(page, seed());
		await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 0, pageSize: 50, sections: {} } }));
		await page.goto('/playlist/pl1?ids=b,a');
		await expect(page.getByTestId('lesson-card')).toHaveCount(2);
		await expect(page.getByTestId('pl-options')).toHaveCount(0);
		await expect(page.getByTestId('pl-item')).toHaveCount(0);
		await page.goto('/playlist/stories');
		await expect(page.getByTestId('pl-options')).toHaveCount(0);
	});

	test("the write goes to the playlist of the person signed in, and nobody else's list can be opened for editing", async ({ page }) => {
		await seedFake(page, seed({ playlistDocs: { 'u2/pl9': { name: 'Theirs', lessonIds: ['a'] } } }));
		await page.goto('/playlist/pl9');
		await expect(page.getByTestId('pl-missing')).toBeVisible();
		await expect(page.getByTestId('pl-options')).toHaveCount(0);
	});

	test('accessibility: axe finds no WCAG A/AA violations with the list, the menu and the confirmation open', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed());
		await page.goto('/playlist/pl1');
		await expect(page.getByTestId('pl-options').first()).toBeVisible();
		// Contrast is measured once the menu and the dialog have finished fading in (mid-fade colours are not what anyone reads).
		const settled = () => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
		const axe = async () => (await settled(), new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze());
		expect((await axe()).violations.map((v) => `list ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await open(page, 'Bravo');
		expect((await axe()).violations.map((v) => `menu ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		await page.getByTestId('pl-act-remove').click();
		await expect(page.getByTestId('pl-confirm')).toBeVisible();
		expect((await axe()).violations.map((v) => `confirm ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
