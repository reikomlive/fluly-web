import { expect, type Page } from '@playwright/test';
import { mockTranslation, seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const sec = (ms: number) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0 });
const player = (id: string, name: string) => ({ userId: id, displayName: name, photoUrl: null, languageLevel: 'A1', xp: 0, gamesWon: 0, gamesPlayed: 0, isReady: false, isConnected: true, joinedAt: 1 });
const SP = 'games/word_duel_sessions/active/s1';
const waiting = () => ({ sessionId: 's1', gameType: 'wordDuel', status: 'waiting', player1: player('u1', 'Ana'), player2: null, languageCode: 'fr', difficultyLevel: 'beginner', createdAt: sec(Date.now()), rounds: [], totalRounds: 10, player1Score: 0, player2Score: 0, currentRoundIndex: 0 });
const vword = (word: string, translation: string) => ({ word, translation, language: 'fr', status: 1, lastReviewed: sec(Date.now()), createdAt: sec(Date.now()) });
const base = (extra: Record<string, unknown> = {}) => ({
	sessionUid: 'u1',
	users: { u1: { email: 'a@b.c', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' } } },
	vocab: { u1: {} },
	...extra
});
const card = (id: string, difficulty: string) => ({ id, title: id, language: 'fr', type: 'text', owner: 'system_course', imageUrl: null, difficulty, genre: 'x', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: null, createdAtKind: 'missing', mediaKind: 'none' });
async function catalog(page: Page, cards: unknown[], words: Record<string, string>) {
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: cards }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: cards }));
	await page.route('**/catalog/cards/fr/words/*.json', (r) => {
		const id = decodeURIComponent(new URL(r.request().url()).pathname.split('/').pop()!.replace('.json', ''));
		return words[id] ? r.fulfill({ json: words[id] }) : r.fulfill({ status: 404, body: '' });
	});
}
const rounds = async (page: Page) => (await page.evaluate((p) => (window as any).__flulyFake.gameRaw(p), SP)).rounds.map((r: any) => ({ word: r.word, translation: r.translation }));

test.describe('word duel with an empty vocabulary', () => {
	test('lesson words of the level (own lessons and catalog), translated, start the game', async ({ page }) => {
		await mockTranslation(page, 'house');
		await catalog(page, [card('cat1', 'beginner'), card('cat2', 'advanced')], { cat1: 'jardin fenetre', cat2: 'secret' });
		await seedFake(page, base({
			userLessons: { l1: { userId: 'u1', language: 'fr', title: 'Mine', content: 'Une grande cuisine', difficulty: 'beginner', createdAt: sec(Date.now()) } },
			gameDocs: { [SP]: waiting() }
		}));
		await page.goto('/games/word-duel?session=s1');
		await expect(page.getByTestId('wd-waiting')).toBeVisible();
		const r = await rounds(page);
		expect(r.map((x: any) => x.word).sort()).toEqual(['cuisine', 'fenetre', 'grande', 'jardin']);
		expect(r.every((x: any) => x.translation === 'house')).toBe(true);
	});
	test('saved words come first and lesson words top the game up', async ({ page }) => {
		await mockTranslation(page, 'thing');
		await catalog(page, [card('cat1', 'beginner')], { cat1: 'jardin' });
		await seedFake(page, base({ vocab: { u1: { m: vword('maison', 'house'), c: vword('chat', 'cat') } }, gameDocs: { [SP]: waiting() } }));
		await page.goto('/games/word-duel?session=s1');
		await expect(page.getByTestId('wd-waiting')).toBeVisible();
		expect((await rounds(page)).map((x: any) => x.word).sort()).toEqual(['chat', 'jardin', 'maison']);
	});
	test('with no lessons at all the built-in list is used and the error is not shown', async ({ page }) => {
		await mockTranslation(page);
		await catalog(page, [], {});
		await seedFake(page, base({ gameDocs: { [SP]: waiting() } }));
		await page.goto('/games/word-duel?session=s1');
		await expect(page.getByTestId('wd-waiting')).toBeVisible();
		await expect(page.getByTestId('wd-error')).toHaveCount(0);
		expect(await rounds(page)).toEqual(expect.arrayContaining([{ word: 'Maison', translation: 'House' }]));
		expect((await rounds(page)).map((x: any) => x.word).sort()).toEqual(['Maintenant', 'Maison', 'Toujours']);
		expect((await page.evaluate((p) => (window as any).__flulyFake.gameRaw(p), SP)).status).toBe('waiting');
	});
});

test.describe('lingua squash with an empty vocabulary', () => {
	test('lesson words at my level are translated and used for the run', async ({ page }) => {
		await mockTranslation(page, 'garden');
		await catalog(page, [card('cat1', 'beginner'), card('cat2', 'advanced')], { cat1: 'jardin fenetre', cat2: 'secret' });
		await seedFake(page, base());
		await page.goto('/games/lingua-squash');
		await expect(page.getByTestId('sq-nowords')).toHaveCount(0);
		await page.getByTestId('sq-start').click();
		await page.waitForFunction(() => !!(window as any).__flulySquash);
		await page.evaluate(() => (window as any).__flulySquash.step(0.1, 30));
		const words = await page.evaluate(() => (window as any).__flulySquash.engine().obstacles.map((o: any) => `${o.word.text}=${o.word.translation}`));
		expect(words.length).toBeGreaterThan(0);
		for (const w of words) expect(['jardin=garden', 'fenetre=garden']).toContain(w);
	});
	test('nothing found: the built-in list still starts the run', async ({ page }) => {
		await mockTranslation(page);
		await catalog(page, [], {});
		await seedFake(page, base());
		await page.goto('/games/lingua-squash');
		await expect(page.getByTestId('sq-start')).toBeVisible();
		await page.getByTestId('sq-start').click();
		await page.waitForFunction(() => !!(window as any).__flulySquash);
		await page.evaluate(() => (window as any).__flulySquash.step(0.1, 30));
		const texts = await page.evaluate(() => (window as any).__flulySquash.engine().obstacles.map((o: any) => o.word.text));
		for (const t of texts) expect(['Maintenant', 'Toujours', 'Maison']).toContain(t);
	});
});
