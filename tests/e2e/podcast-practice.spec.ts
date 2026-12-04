import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { test, ready, seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'es', currentLanguage: 'en', targetLanguages: ['en'], languageLevels: { en: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const signedIn = { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } };
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);

async function open(page: Page, id: string) {
	await page.goto(`/lesson/${id}`);
	await ready(page);
}

test.describe('podcast practice button', () => {
	test('shown only for podcasts with checks; a plain audio lesson and a text lesson have none', async ({ page }) => {
		await seedFake(page, signedIn);
		await open(page, 'fs_not_pod');
		await expect(page.getByTestId('podcast-practice-open')).toHaveCount(0);
		await open(page, 'fs_lesson');
		await expect(page.getByTestId('podcast-practice-open')).toHaveCount(0);
		await open(page, 'fs_pod_curated');
		await expect(page.getByTestId('podcast-practice-open')).toHaveText('Listen and understand');
		await open(page, 'fs_pod_vocab');
		await expect(page.getByTestId('podcast-practice-open')).toHaveText('Vocabulary');
	});

	test('curated checks: answers are locked until the clip has played; right and wrong feedback; evidence written once', async ({ page }) => {
		await seedFake(page, signedIn);
		await open(page, 'fs_pod_curated');
		await page.getByTestId('play').click(); // the episode plays, then the dialog pauses it
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		await page.getByTestId('podcast-practice-open').click();
		const dialog = page.getByTestId('podcast-practice');
		await expect(dialog).toBeVisible();
		await expect(page.getByTestId('play')).toHaveAccessibleName('Play'); // the episode was paused
		await expect(page.getByTestId('pp-count')).toHaveText('1/2'); // the check outside the episode is dropped
		await expect(page.getByTestId('pp-prompt')).toHaveText('Question c1?');
		const options = page.getByTestId('pp-option');
		await expect(options).toHaveCount(3);
		for (const o of await options.all()) await expect(o).toBeDisabled();

		await page.getByTestId('pp-play').click();
		await expect(page.getByTestId('pp-play')).toHaveAccessibleName('Pause'); // playing (or loading) the clip
		for (const o of await options.all()) await expect(o).toBeDisabled(); // not heard yet
		await expect(options.first()).toBeEnabled({ timeout: 8000 }); // the 1 s clip ended
		await expect(page.getByTestId('pp-play')).toHaveAccessibleName('Play');

		expect(await new AxeBuilder({ page }).analyze().then((r) => r.violations)).toEqual([]);

		await options.filter({ hasText: /^Right$/ }).click();
		await expect(page.getByTestId('pp-verdict')).toHaveText('Correct!');
		await expect(page.getByTestId('pp-explanation')).toHaveText('It was said first.');
		for (const o of await options.all()) await expect(o).toBeDisabled(); // one answer per check
		await expect.poll(async () => (await fake(page)).masteryEvidence.length).toBe(1);
		const first = (await fake(page)).masteryEvidence[0];
		expect(first.uid).toBe('u1');
		expect(first.data).toMatchObject({
			userId: 'u1', language: 'en', ability: 'listeningComprehension', score: 1, reliability: 0.6, source: 'reviewed_podcast_listening',
			sourceId: 'fs_pod_curated', taskId: 'c1', description: 'Curated Podcast'
		});

		await page.getByTestId('pp-next').click();
		await expect(page.getByTestId('pp-count')).toHaveText('2/2');
		await expect(options.first()).toBeDisabled(); // locked again for the next check
		await page.getByTestId('pp-play').click();
		await expect(options.first()).toBeEnabled({ timeout: 8000 });
		await options.filter({ hasText: /^Wrong$/ }).click();
		await expect(page.getByTestId('pp-verdict')).toHaveText('Correct answer: Right');
		await expect(page.getByTestId('pp-explanation')).toHaveCount(0);
		await expect.poll(async () => (await fake(page)).masteryEvidence.length).toBe(2);
		expect((await fake(page)).masteryEvidence[1].data).toMatchObject({ score: 0, taskId: 'c2', source: 'reviewed_podcast_listening' });
		await expect(page.getByTestId('pp-next')).toHaveText('Done');
		await page.getByTestId('pp-next').click();
		await expect(dialog).toHaveCount(0);

		// Asking the same check again does not write a second record (firstAttemptOnly).
		await page.getByTestId('podcast-practice-open').click();
		await page.getByTestId('pp-play').click();
		await expect(page.getByTestId('pp-option').first()).toBeEnabled({ timeout: 8000 });
		await page.getByTestId('pp-option').filter({ hasText: /^Other$/ }).click();
		await expect(page.getByTestId('pp-verdict')).toBeVisible();
		await page.waitForTimeout(400);
		expect((await fake(page)).masteryEvidence).toHaveLength(2);
	});

	test('Pause stops the clip without unlocking the answers; the keyboard reaches the controls', async ({ page }) => {
		await seedFake(page, signedIn);
		await open(page, 'fs_pod_curated');
		await page.getByTestId('podcast-practice-open').focus();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('podcast-practice')).toBeVisible();
		await page.getByTestId('pp-play').click();
		await expect(page.getByTestId('pp-play')).toHaveAccessibleName('Pause');
		await page.getByTestId('pp-play').click();
		await expect(page.getByTestId('pp-play')).toHaveAccessibleName('Play');
		await expect(page.getByTestId('pp-option').first()).toBeDisabled();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('podcast-practice')).toHaveCount(0);
	});

	test('pilot checks are practice only: no evidence; guests are not recorded either', async ({ page }) => {
		await seedFake(page, signedIn);
		await open(page, 'fs_pod_pilot');
		await page.getByTestId('podcast-practice-open').click();
		await expect(page.getByTestId('pp-count')).toHaveCount(0); // a single check shows no counter
		await page.getByTestId('pp-play').click();
		await expect(page.getByTestId('pp-option').first()).toBeEnabled({ timeout: 8000 });
		await page.getByTestId('pp-option').filter({ hasText: /^Right$/ }).click();
		await expect(page.getByTestId('pp-verdict')).toHaveText('Correct!');
		await expect(page.getByTestId('pp-next')).toHaveText('Done');
		await page.waitForTimeout(400);
		expect((await fake(page)).masteryEvidence).toHaveLength(0);
	});

	test('transcript vocabulary checks record recognition evidence at .35', async ({ page }) => {
		await seedFake(page, signedIn);
		await open(page, 'fs_pod_vocab');
		await page.getByTestId('podcast-practice-open').click();
		await expect(page.getByTestId('podcast-practice').getByRole('heading')).toHaveText('Vocabulary');
		await expect(page.getByTestId('pp-prompt')).toContainText('_____');
		await page.getByTestId('pp-play').click();
		await expect(page.getByTestId('pp-option').first()).toBeEnabled({ timeout: 8000 });
		await page.getByTestId('pp-option').first().click();
		await expect.poll(async () => (await fake(page)).masteryEvidence.length).toBe(1);
		expect((await fake(page)).masteryEvidence[0].data).toMatchObject({
			ability: 'recognitionVocabulary', reliability: 0.35, source: 'podcast_vocabulary_check', sourceId: 'fs_pod_vocab', description: 'Vocabulary Podcast'
		});
		expect((await fake(page)).masteryEvidence[0].data.taskId).toMatch(/^check_/);
	});

	test('guests can practise and nothing is written', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await open(page, 'fs_pod_curated');
		await page.getByTestId('podcast-practice-open').click();
		await page.getByTestId('pp-play').click();
		await expect(page.getByTestId('pp-option').first()).toBeEnabled({ timeout: 8000 });
		await page.getByTestId('pp-option').filter({ hasText: /^Right$/ }).click();
		await expect(page.getByTestId('pp-verdict')).toHaveText('Correct!');
		await page.waitForTimeout(300);
		expect((await fake(page)).masteryEvidence).toHaveLength(0);
	});
});
