import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { mockTranslation, ready, seedFake, tapWord, test, todayInBrowser } from './helpers';

test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
const axe = async (page: Page) => {
	await settle(page);
	const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
	expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
};
type Answer = { status?: number; json: unknown };
/** web-tools answers: every request body is recorded; `answer` decides the response. */
async function mockTools(page: Page, answer: (body: any) => Answer) {
	const calls: any[] = [];
	await page.route('**/functions/v1/web-tools', async (route) => {
		const body = route.request().postDataJSON();
		// the word card's translation also asks LibreTranslate through this function: not part of what is measured here
		if (body.action === 'libretranslate') return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ translation: null, configured: false }) });
		calls.push(body);
		const a = answer(body);
		await route.fulfill({ status: a.status ?? 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(a.json) });
	});
	return calls;
}

// ---- AI Rewrite --------------------------------------------------------------------------------------------------------------------
const profile = (isPremium = false) => ({ isPremium, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' });
const own = (id: string) => ({ id, userId: 'u1', title: `Mine ${id}`, language: 'fr', type: 'text', genre: 'news', content: 'Le chat dort sur le canapé. Il fait beau.', sentences: ['Le chat dort sur le canapé.', 'Il fait beau.'], createdAt: '2026-02-01T00:00:00.000Z', isFavorite: false, isLocal: false, isPublic: false });
const rewriteSeed = (isPremium = false) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: profile(isPremium) } }, userLessons: { a: own('a') }, lessonDocs: { a: own('a') } });
const menuOf = (page: Page, title: string) => page.getByRole('button', { name: `Options for ${title}` });

test.describe('AI Rewrite', () => {
	test('the tile comes first with the Pro badge for a free person, none for Premium', async ({ page }) => {
		await seedFake(page, rewriteSeed());
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		const dlg = page.getByTestId('lesson-options');
		await expect(dlg.getByRole('button').first()).toContainText('AI Rewrite');
		await expect(page.getByTestId('opt-pro')).toHaveText('Pro');
		await axe(page);
	});

	test('Premium has no Pro badge', async ({ page }) => {
		await seedFake(page, rewriteSeed(true));
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await expect(page.getByTestId('opt-rewrite')).toBeVisible();
		await expect(page.getByTestId('opt-pro')).toHaveCount(0);
	});

	test('Target Level, then the server text becomes a new favorite lesson "<title> (B1)" that opens', async ({ page }) => {
		const calls = await mockTools(page, () => ({ json: { configured: true, content: 'Le chat dort. Il fait beau.' } }));
		await seedFake(page, rewriteSeed());
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-rewrite').click();
		const dlg = page.getByTestId('lesson-options');
		await expect(dlg).toContainText('Target Level');
		await expect(dlg).toContainText('The AI will rewrite this story for you.');
		await expect(dlg.getByRole('group', { name: 'Target Level' }).getByRole('button')).toHaveText(['A1', 'A2', 'B1', 'B2', 'C1']);
		await axe(page);
		await page.getByTestId('rewrite-B1').click();
		await expect(page).toHaveURL(/\/lesson\/[0-9a-f-]{36}$/);
		expect(calls).toEqual([{ action: 'rewrite', content: 'Le chat dort sur le canapé. Il fait beau.', level: 'B1', language: 'fr' }]);
		const writes = (await fake(page)).storyWrites;
		expect(writes).toHaveLength(1);
		expect(writes[0]).toMatchObject({ userId: 'u1', title: 'Mine a (B1)', content: 'Le chat dort. Il fait beau.', type: 'text', originality: 'ai_story', source: 'ai', isFavorite: true, difficulty: 'B1', originalAuthorId: 'u1', language: 'fr' });
	});

	test('the free limit of the server says "AI Limit reached. Upgrade to Pro." and offers Upgrade; nothing is saved', async ({ page }) => {
		await mockTools(page, () => ({ status: 429, json: { error: 'AI Limit reached. Upgrade to Pro.', code: 'free-limit' } }));
		await seedFake(page, rewriteSeed());
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-rewrite').click();
		await page.getByTestId('rewrite-A2').click();
		await expect(page.getByTestId('rewrite-error')).toHaveText('AI Limit reached. Upgrade to Pro.');
		await expect(page.getByTestId('rewrite-upgrade')).toHaveAttribute('href', '/premium');
		expect((await fake(page)).storyWrites).toHaveLength(0);
		await axe(page);
	});

	test('no key on the server and other failures say so without saving', async ({ page }) => {
		let off = true;
		await mockTools(page, () => (off ? { json: { configured: false } } : { status: 502, json: { error: 'The rewrite is temporarily unavailable.' } }));
		await seedFake(page, rewriteSeed());
		await page.goto('/library');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-rewrite').click();
		await page.getByTestId('rewrite-C1').click();
		await expect(page.getByTestId('rewrite-error')).toHaveText('AI is not available right now. Please try again later.');
		off = false;
		await page.keyboard.press('Escape');
		await menuOf(page, 'Mine a').click();
		await page.getByTestId('opt-rewrite').click();
		await page.getByTestId('rewrite-C1').click();
		await expect(page.getByTestId('rewrite-error')).toHaveText('That did not work. Please try again.');
		expect((await fake(page)).storyWrites).toHaveLength(0);
	});
});

// ---- AI word explanation -----------------------------------------------------------------------------------------------------------
const reader = { sessionUid: 'u1', users: { u1: { email: 'l@e.c', verified: true, profile: { isPremium: false, nativeLanguage: 'es', currentLanguage: 'en', languageLevels: { en: 'a1' } } } } };
const EXPLANATION = 'Meaning: a greeting. Examples: (Hello, friend). Memory Tip: it sounds like "hell-o".';
async function openCard(page: Page, word: string) {
	await tapWord(page, 0, word);
	await expect(page.getByTestId('translation')).not.toHaveAttribute('aria-busy', 'true');
}

test.describe('AI word explanation', () => {
	test.beforeEach(async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('fluly_web.native_language', 'es'));
		await mockTranslation(page);
	});

	test('Explain with AI asks the server once, shows the text, and saves it under ai_expl_<target>_<native>_<word>', async ({ page }) => {
		const calls = await mockTools(page, () => ({ json: { configured: true, explanation: EXPLANATION } }));
		await seedFake(page, reader);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await openCard(page, 'Hello');
		await page.getByTestId('explain-open').click();
		await expect(page.getByTestId('explain-text')).toHaveText(EXPLANATION);
		expect(calls).toEqual([{ action: 'explain-word', text: 'Hello', targetLanguage: 'en', nativeLanguage: 'es' }]);
		expect(await page.evaluate(() => localStorage.getItem('flutter.ai_expl_en_es_hello'))).toBe(JSON.stringify(EXPLANATION));
		expect(await page.evaluate(() => localStorage.getItem('flutter.ai_usage_count'))).toBe('1');
		await axe(page);
		// the same word again costs nothing: no request, no count
		await page.getByTestId('word-card').getByRole('button', { name: 'Close' }).click();
		await openCard(page, 'Hello');
		await page.getByTestId('explain-open').click();
		await expect(page.getByTestId('explain-text')).toHaveText(EXPLANATION);
		expect(calls).toHaveLength(1);
		expect(await page.evaluate(() => localStorage.getItem('flutter.ai_usage_count'))).toBe('1');
	});

	test('a free person who used today\'s five sees the limit and UPGRADE; no request is made', async ({ page }) => {
		const calls = await mockTools(page, () => ({ json: { configured: true, explanation: EXPLANATION } }));
		await seedFake(page, reader);
		await page.goto('/home');
		const today = await todayInBrowser(page);
		await page.evaluate((d) => {
			localStorage.setItem('flutter.ai_usage_date', JSON.stringify(d));
			localStorage.setItem('flutter.ai_usage_count', '5');
		}, today);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await openCard(page, 'Hello');
		await page.getByTestId('explain-open').click();
		await expect(page.getByTestId('explain-limit')).toContainText("You've used your 5 free AI explanations for today.");
		await expect(page.getByTestId('explain-upgrade')).toHaveAttribute('href', '/premium');
		expect(calls).toHaveLength(0);
		await axe(page);
	});

	test('an unavailable server or a missing key shows the service message and nothing is saved', async ({ page }) => {
		await mockTools(page, () => ({ json: { configured: false } }));
		await seedFake(page, reader);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await openCard(page, 'Hello');
		await page.getByTestId('explain-open').click();
		await expect(page.getByTestId('explain-error')).toContainText('The explanation service is temporarily unavailable.');
		expect(await page.evaluate(() => localStorage.getItem('flutter.ai_expl_en_es_hello'))).toBeNull();
	});

	test('guests have no Explain button', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await openCard(page, 'Hello');
		await expect(page.getByTestId('explain-open')).toHaveCount(0);
	});
});

// ---- Deep Analysis and the AI fallback of the lesson finder ----------------------------------------------------------------------
const lessonCard = (id: string, o: Record<string, unknown> = {}) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner: 'user_x', imageUrl: null, difficulty: 'A1', genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2020-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none', ...o
});
const CARDS = [lessonCard('plain'), lessonCard('news1', { genre: 'News' }), lessonCard('adv', { difficulty: 'C1' })];
const finderSeed = (level: string) => ({
	sessionUid: 'u1',
	users: { u1: { email: 'a@b.c', profile: { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: level }, displayName: 'Ana', email: 'a@b.c', doc: { lastLoginDate: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } } } } }
});
async function openFinder(page: Page, level: string) {
	await page.addInitScript(() => {
		Math.random = () => 0;
		localStorage.setItem('flutter.push_opt_in_asked_u1', 'true');
	});
	await seedFake(page, finderSeed(level));
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 3, pageSize: 50, sections: { other: { count: 3, pages: 1 } } } }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: CARDS }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: CARDS }));
	await page.route('**/catalog/cards/fr/other/head.json', (r) => r.fulfill({ json: CARDS }));
	await page.goto('/home');
	await page.getByTestId('finder-fab').click();
	await expect(page.getByTestId('finder-sheet')).toBeVisible();
}
const AI = { configured: true, lessonId: 'news1', reason: 'A short news story suits your wish.' };

test.describe('Smart Lesson Finder AI', () => {
	test('Deep Analysis is offered; a thin local signal asks the AI, whose choice and reason are shown', async ({ page }) => {
		const calls = await mockTools(page, () => ({ json: AI }));
		await openFinder(page, 'B1'); // every lesson is A1 or C1: nothing scores 2
		await expect(page.getByTestId('finder-deep')).toHaveText('Deep Analysis');
		await page.getByTestId('finder-text').fill('a quiet evening');
		await page.getByTestId('finder-find').click();
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson news1');
		await expect(page.getByTestId('finder-ai-reason')).toHaveText('A short news story suits your wish.');
		expect(calls).toHaveLength(1);
		expect(calls[0]).toMatchObject({ action: 'lesson-analysis', mood: 'a quiet evening', level: 'intermediate', topics: [] });
		expect(calls[0].candidates.map((c: any) => c.id).sort()).toEqual(['adv', 'news1', 'plain']);
		expect(calls[0].candidates[0]).toMatchObject({ title: expect.stringContaining('Lesson'), genre: expect.any(String), level: expect.any(String), type: 'text' });
		await axe(page);
		await page.getByTestId('finder-start').click();
		await expect(page).toHaveURL(/\/lesson\/news1$/);
	});

	test('{configured:false}, an error and an answer that is not a candidate all leave the best local result', async ({ page }) => {
		let n = 0;
		const answers: Answer[] = [{ json: { configured: false } }, { status: 502, json: { error: 'No recommendation this time.' } }, { json: { configured: true, lessonId: 'invented', reason: 'x' } }];
		const calls = await mockTools(page, () => answers[n++]);
		await openFinder(page, 'B1'); // every lesson is A1 or C1: nothing scores 2
		for (let i = 0; i < 3; i++) {
			await page.getByTestId('finder-find').click();
			await expect(page.getByTestId('finder-title')).toHaveText('Lesson plain'); // Math.random is 0: the first of the best three
			await expect(page.getByTestId('finder-ai-reason')).toHaveCount(0);
			await page.getByTestId('finder-again').click();
		}
		expect(calls).toHaveLength(3);
	});

	test('a strong local match does not ask the AI; Deep Analysis always does', async ({ page }) => {
		const calls = await mockTools(page, () => ({ json: { configured: true, lessonId: 'adv', reason: '' } }));
		await openFinder(page, 'A1'); // plain and news1 score 3
		await page.getByTestId('finder-find').click();
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson plain');
		expect(calls).toHaveLength(0);
		await page.getByTestId('finder-again').click();
		await page.getByTestId('finder-deep').click();
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson adv');
		await expect(page.getByTestId('finder-ai-reason')).toHaveText('Chosen by AI based on your profile.');
		expect(calls).toHaveLength(1);
	});

	test('the waiting state is a status the page announces', async ({ page }) => {
		let release: () => void = () => {};
		const gate = new Promise<void>((r) => (release = r));
		await page.route('**/functions/v1/web-tools', async (route) => {
			await gate;
			await route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(AI) });
		});
		await openFinder(page, 'B1'); // every lesson is A1 or C1: nothing scores 2
		await page.getByTestId('finder-find').click();
		await expect(page.getByTestId('finder-thinking')).toHaveText('Analyzing lessons...');
		await axe(page);
		release();
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson news1');
	});
});
