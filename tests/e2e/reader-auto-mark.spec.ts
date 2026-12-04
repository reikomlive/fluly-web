import { expect, type Page } from '@playwright/test';
import { ready, seedFake, test, USER } from './helpers';

test.use({ locale: 'en-US' });

const stamp = { seconds: 1, nanoseconds: 0 };
const word = (w: string, status: number, translation: string) => ({ word: w, translation, language: 'en', status, lastReviewed: stamp, createdAt: stamp });
// fx_story_en: "Hello world." / "It's a nice day." / "Don't panic!"
const seed = (extra: Record<string, unknown> = {}) => ({
	sessionUid: 'u1',
	users: { u1: USER },
	vocab: { u1: { hello: word('Hello', 0, 'hola'), world: word('world', 3, 'mundo'), nice: word('nice', 1, 'agradable'), day: word('day', 0, '') } },
	...extra
});
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
async function open(page: Page) {
	// Sentence mode starts on the first sentence, so Next leaves sentence 0.
	await page.addInitScript(() => localStorage.setItem('fluly_web.sentence_mode', '1'));
	await page.goto('/lesson/fx_story_en');
	await ready(page);
	await expect(page.getByTestId('sentence-count')).toHaveText('1 / 3');
	await expect.poll(() => page.evaluate(() => (window as any).__flulyReader.vocabularySize)).toBe(4);
}
async function chooseMode(page: Page, mode: string) {
	await page.getByTestId('tools-open').click();
	await page.getByTestId(`auto-mark-${mode}`).click();
	await expect(page.getByTestId('reader-tools')).toHaveCount(0);
}
const next = (page: Page) => page.getByRole('button', { name: 'Next sentence' }).click();
const written = async (page: Page) => ((await fake(page)).vocabWrites as Array<{ id: string; write: Record<string, any> }>).map((w) => w.id).sort();

test.describe('auto-mark while reading', () => {
	test('Off by default: Next sentence writes nothing, and the sheet shows Off', async ({ page }) => {
		await seedFake(page, seed());
		await open(page);
		await next(page);
		await expect(page.getByTestId('sentence-count')).toHaveText('2 / 3');
		await page.getByTestId('tools-open').click();
		await expect(page.getByTestId('auto-mark-off')).toBeChecked();
		expect((await fake(page)).vocabWrites).toEqual([]);
		expect((await fake(page)).readerAutoMarkWrites).toEqual([]);
	});

	test('New words only: only status 0 words with a translation are marked, the choice is stored in preferences/reader', async ({ page }) => {
		await seedFake(page, seed());
		await open(page);
		await chooseMode(page, 'unknownOnly');
		expect((await fake(page)).readerAutoMarkWrites).toEqual([{ uid: 'u1', mode: 'unknownOnly' }]);
		await next(page); // leaves "Hello world.": Hello is new, world is status 3
		await expect.poll(() => written(page)).toEqual(['hello']);
		await next(page); // leaves "It's a nice day.": nice is status 1, day has no translation
		await next(page);
		expect(await written(page)).toEqual(['hello']);
	});

	test('All words: the sentence just left is written as Known with xpGained +0 and no XP is added', async ({ page }) => {
		await seedFake(page, seed({ readerAutoMark: { u1: 'all' } })); // the saved mode is read from the account
		await open(page);
		await next(page);
		await expect.poll(() => written(page)).toEqual(['hello', 'world']);
		const writes = (await fake(page)).vocabWrites as Array<{ id: string; write: Record<string, any> }>;
		for (const w of writes) {
			expect(w.write.status).toBe(5);
			expect(w.write.xpGained).toEqual({ $increment: 0 });
			expect(w.write.timesEncountered).toEqual({ $increment: 1 });
			expect(w.write.translation).toBe(w.id === 'hello' ? 'hola' : 'mundo');
			// learnedAt is set only when the word goes from status 0 (world was already learning and had none)
			if (w.id === 'hello') expect(w.write.learnedAt).not.toBeNull();
			else expect(w.write.learnedAt).toBeNull();
		}
		await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
		expect((await fake(page)).xp.u1 ?? 0).toBe(0);
	});

	test('Learning and new words reaches status 1 as well', async ({ page }) => {
		await seedFake(page, seed({ readerAutoMark: { u1: 'learningAndNew' } }));
		await open(page);
		await next(page);
		await next(page); // leaves "It's a nice day."
		await expect.poll(() => written(page)).toEqual(['hello', 'nice']);
	});

	test('a guest keeps the choice in the Flutter pref key and writes no vocabulary', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('fluly_web.sentence_mode', '1'));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await chooseMode(page, 'all');
		expect(await page.evaluate(() => localStorage.getItem('flutter.reader_auto_mark_mode'))).toBe('"all"');
		await next(page);
		expect((await fake(page)).vocabWrites).toEqual([]);
		await page.reload();
		await ready(page);
		await page.getByTestId('tools-open').click();
		await expect(page.getByTestId('auto-mark-all')).toBeChecked();
	});
});
