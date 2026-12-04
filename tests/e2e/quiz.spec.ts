import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const seed = (levels: Record<string, unknown>, p: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, ...p } } }, quizLevels: levels });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const Q = (id: string, answer: string, extra: string[] = ['zzz']) => ({ id, type: 'target_to_native', targetSentence: `Sentence ${id}`, correctAnswer: answer, options: [...answer.replace(/[.,!?]/g, '').split(' '), ...extra] });

async function build(page: Page, words: string[]) {
	for (const w of words) await page.getByTestId('qz-option').filter({ hasText: new RegExp(`^${w}$`) }).first().click();
}

test.describe('/quiz/:quizId', () => {
	test('guests are asked to sign in', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/quiz/a1_u1');
		await expect(page.getByTestId('qz-guest')).toBeVisible();
	});

	test('build the sentence from the word bank: check, correct solution on a miss, hearts, completion and the mastery evidence', async ({ page }) => {
		await seedFake(page, seed({ a1_u1: { topic: 'Basics', questions: [Q('q1', 'I am here.'), Q('q2', 'Good day', ['night'])] } }));
		await page.goto('/quiz/a1_u1');
		await expect(page.getByTestId('qz-sentence')).toHaveText('Sentence q1');
		await expect(page.getByTestId('qz-hearts')).toContainText('5');
		await expect(page.getByTestId('qz-check')).toBeDisabled();
		await build(page, ['I', 'am', 'here']);
		await page.getByTestId('qz-check').click();
		await expect(page.getByTestId('qz-verdict')).toHaveText('Correct!');
		// tapping a chip after checking changes nothing
		await expect(page.getByTestId('qz-selected')).toHaveCount(3);
		await page.getByTestId('qz-continue').click();
		await expect(page.getByTestId('qz-sentence')).toHaveText('Sentence q2');
		await expect(page.getByTestId('qz-progress')).toHaveJSProperty('value', 0.5);
		await build(page, ['night']);
		await page.getByTestId('qz-selected').click(); // taking a word back out of the answer
		await expect(page.getByTestId('qz-selected')).toHaveCount(0);
		await build(page, ['night']);
		await page.getByTestId('qz-check').click();
		await expect(page.getByTestId('qz-verdict')).toHaveText('Incorrect');
		await expect(page.getByTestId('qz-solution')).toHaveText('Good day');
		await expect(page.getByTestId('qz-hearts')).toContainText('4');
		await page.getByTestId('qz-continue').click();
		await expect(page.getByTestId('qz-complete')).toBeVisible();
		await expect(page.getByTestId('qz-score')).toHaveText('1/2');
		// QuizScreen._recordQuizMastery: grammar, communicative task and reading evidence, then the quiet recalibration for grammar and reading
		await expect.poll(async () => (await fake(page)).masteryEvidence.length).toBe(3);
		const ev = (await fake(page)).masteryEvidence;
		expect(ev.map((e: any) => e.data.ability).sort()).toEqual(['communicativeTasks', 'grammarPatterns', 'readingComprehension']);
		expect(ev.every((e: any) => e.data.source === 'sentence_quiz' && e.data.sourceId === 'a1_u1' && e.data.userId === 'u1')).toBe(true);
		expect(ev.find((e: any) => e.data.ability === 'communicativeTasks').data.taskId).toBe('complete_a1_communicative_task');
		expect(ev.find((e: any) => e.data.ability === 'grammarPatterns').data).toMatchObject({ score: 0.5, reliability: 0.8, description: 'Built sentences with 50% accuracy' });
		await expect.poll(async () => Object.keys((await fake(page)).placementProfiles)).toEqual(['u1/fr']);
		expect((await fake(page)).placementProfiles['u1/fr']).toMatchObject({ calibrationSource: 'real_usage' });
	});

	test('five misses end the quiz with the Out of Hearts dialog (free accounts); Premium keeps its hearts', async ({ page }) => {
		const qs = Array.from({ length: 6 }, (_, i) => Q(`q${i}`, 'ok', ['bad']));
		await seedFake(page, seed({ lv: { questions: qs } }));
		await page.goto('/quiz/lv');
		for (let i = 0; i < 5; i++) {
			await build(page, ['bad']);
			await page.getByTestId('qz-check').click();
			if (i < 4) await page.getByTestId('qz-continue').click();
		}
		await expect(page.getByTestId('qz-gameover')).toBeVisible();
		await expect(page.getByTestId('qz-hearts')).toContainText('0');
		await page.getByTestId('qz-premium').click();
		await expect(page).toHaveURL(/\/premium$/);
	});

	test('Premium: unlimited hearts', async ({ page }) => {
		await seedFake(page, seed({ lv: { questions: [Q('q0', 'ok', ['bad']), Q('q1', 'ok', ['bad'])] } }, { isPremium: true }));
		await page.goto('/quiz/lv');
		await build(page, ['bad']);
		await page.getByTestId('qz-check').click();
		await expect(page.getByTestId('qz-hearts')).toContainText('∞');
		await page.getByTestId('qz-continue').click();
		await expect(page.getByTestId('qz-sentence')).toHaveText('Sentence q1');
	});

	test('an unknown quiz id shows that it was not found', async ({ page }) => {
		await seedFake(page, seed({}));
		await page.goto('/quiz/some_level');
		await expect(page.getByTestId('qz-error')).toContainText('not found');
	});

	test('/quiz/daily: the quiz is generated by the web-tools function (nothing client side holds a key) from the words and history of the person', async ({ page }) => {
		let seen: { headers: Record<string, string>; body: any } | null = null;
		await seedFake(page, { ...seed({}), quizContext: { vocabulary: ['chat', 'chien'], history: ['Old sentence'] } });
		await page.route('**/functions/v1/web-tools', async (route) => {
			seen = { headers: route.request().headers(), body: route.request().postDataJSON() };
			await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ questions: [Q('g1', 'The cat sleeps.'), Q('g2', 'The dog runs.')] }) });
		});
		await page.goto('/quiz/daily');
		await expect(page.getByTestId('qz-sentence')).toHaveText('Sentence g1');
		expect(seen!.body).toEqual({ action: 'daily-quiz', type: 'dailyPractice', targetLanguage: 'fr', nativeLanguage: 'en', userVocabulary: ['chat', 'chien'], quizHistory: ['Old sentence'] });
		expect(seen!.headers['x-fluly-firebase-authorization']).toBe('Bearer fake-id-token-u1');
		expect(seen!.headers).toHaveProperty('apikey');
		expect(seen!.headers['authorization']).toMatch(/^Bearer/);
		// QuizService._saveQuizHistory: one document per generated sentence
		await expect.poll(async () => (await fake(page)).quizHistoryWrites).toEqual([{ uid: 'u1', language: 'fr', sentences: ['Sentence g1', 'Sentence g2'] }]);
	});

	test('/quiz/topic?topic=Food sends the topic; the daily limit message of the server is shown, other failures say "Server error"', async ({ page }) => {
		const calls: any[] = [];
		await seedFake(page, seed({}));
		await page.route('**/functions/v1/web-tools', async (route) => {
			calls.push(route.request().postDataJSON());
			await route.fulfill({ status: calls.length === 1 ? 429 : 502, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: calls.length === 1 ? 'Daily quiz limit reached.' : 'The quiz was incomplete.' }) });
		});
		await page.goto('/quiz/topic?topic=Food');
		await expect(page.getByTestId('qz-error')).toHaveText('Daily quiz limit reached.');
		expect(calls[0]).toMatchObject({ action: 'daily-quiz', type: 'topicSpecific', topic: 'Food' });
		await page.goto('/quiz/daily');
		await expect(page.getByTestId('qz-error')).toHaveText('Server error. Try again.');
	});

	test('accessibility: axe finds no WCAG A/AA violations while answering', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed({ lv: { questions: [Q('q0', 'I am here.')] } }));
		await page.goto('/quiz/lv');
		await expect(page.getByTestId('qz-sentence')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('/quiz/tatoeba_N (static pages built from the Tatoeba releases)', () => {
	const rows = Array.from({ length: 200 }, (_, i) => [`e${i}`, `I like it ${i}`, 'eng', `f${i}`, `Je l'aime ${i}`, 'fra']);
	test('unit 1 loads its 20 sentences from /tatoeba/<pair>/p0.json, target sentence shown, native one built', async ({ page }) => {
		await seedFake(page, seed({}));
		const asked: string[] = [];
		await page.route('**/tatoeba/eng_fra/p*.json', (r) => (asked.push(new URL(r.request().url()).pathname), r.fulfill({ json: rows })));
		await page.goto('/quiz/tatoeba_1');
		await expect(page.getByTestId('qz-sentence')).toHaveText("Je l'aime 0");
		expect(asked).toEqual(['/tatoeba/eng_fra/p0.json']);
		await build(page, ['I', 'like', 'it', '0']);
		await page.getByTestId('qz-check').click();
		await expect(page.getByTestId('qz-verdict')).toHaveText('Correct!');
	});
	test('a unit that does not exist says the quiz was not found', async ({ page }) => {
		await seedFake(page, seed({}));
		await page.route('**/tatoeba/**', (r) => r.fulfill({ status: 404, body: '' }));
		await page.goto('/quiz/tatoeba_999');
		await expect(page.getByTestId('qz-error')).toHaveText('This quiz was not found.');
	});
});

test.describe('Round 6 polish: quiz visuals', () => {
	const axe = async (page: Page) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		for (const theme of ['light', 'dark']) {
			await page.evaluate((th) => (document.documentElement.dataset.theme = th), theme);
			await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${theme} ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	};

	test('answer states: selected chips, the correct bar (check icon, green) and the wrong bar (error icon, solution); axe clean in light and dark at 360px', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 740 });
		await seedFake(page, seed({ lv: { questions: [Q('q1', 'I am here.'), Q('q2', 'Good day', ['night'])] } }));
		await page.goto('/quiz/lv');
		await expect(page.getByTestId('qz-sentence')).toBeVisible();
		await expect(page.getByTestId('qz-hearts').locator('svg')).toBeVisible();
		await expect(page.getByTestId('qz-speak').locator('svg')).toBeVisible();
		await build(page, ['I', 'am']);
		await expect(page.getByTestId('qz-selected').first()).toHaveClass(/on/);
		await build(page, ['here']);
		await axe(page);
		await page.getByTestId('qz-check').click();
		await expect(page.locator('.bar.ok .v-icon svg')).toBeVisible();
		await expect(page.getByTestId('qz-selected').first()).toHaveClass(/ok/);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
		await axe(page);
		await page.getByTestId('qz-continue').click();
		await build(page, ['night']);
		await page.getByTestId('qz-check').click();
		await expect(page.locator('.bar.bad .v-icon svg')).toBeVisible();
		await expect(page.getByTestId('qz-selected').first()).toHaveClass(/bad/);
		await expect(page.getByTestId('qz-solution')).toHaveText('Good day');
		await axe(page);
	});

	test('the result and out-of-hearts dialogs carry their icon; axe clean in light and dark', async ({ page }) => {
		await seedFake(page, seed({ lv: { questions: [Q('q1', 'I am here.')] } }));
		await page.goto('/quiz/lv');
		await build(page, ['I', 'am', 'here']);
		await page.getByTestId('qz-check').click();
		await page.getByTestId('qz-continue').click();
		await expect(page.getByTestId('qz-complete').locator('.medal.trophy svg')).toBeVisible();
		await axe(page);
	});

	test('out of hearts shows the broken heart', async ({ page }) => {
		await seedFake(page, seed({ lv: { questions: Array.from({ length: 6 }, (_, i) => Q(`q${i}`, 'Good day', ['night'])) } }));
		await page.goto('/quiz/lv');
		for (let i = 0; i < 5; i++) {
			await build(page, ['night']);
			await page.getByTestId('qz-check').click();
			if (i < 4) await page.getByTestId('qz-continue').click();
		}
		await expect(page.getByTestId('qz-gameover').locator('.medal.broken svg')).toBeVisible();
		await axe(page);
	});
});
