import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'Spanish', targetLanguages: ['es'], languageLevels: { Spanish: 'a1', fr: 'b1' }, displayName: 'Ana', email: 'a@b.c' };
const seed = (extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, ...extra });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);

const DOMAINS = ['vocabulary', 'grammar', 'reading', 'listening'] as const;
/** 8 reviewed items per domain across the difficulty range, a unique correct option per prompt. */
const bank = DOMAINS.flatMap((d) =>
	Array.from({ length: 8 }, (_, i) => ({
		id: `${d[0]}${i}`, language: 'es', domain: d, format: d === 'listening' ? 'listeningMultipleChoice' : 'multipleChoice',
		difficulty: -2.5 + i * 0.7, discrimination: 1.2, prompt: `${d} question ${i}`, passage: d === 'reading' ? `Passage ${i}` : null,
		audioText: d === 'listening' ? 'hola' : null, options: ['uno', 'dos', 'tres', 'cuatro'], correctIndex: (i + d.length) % 4,
		reviewStatus: 'approvedHuman', bankVersion: 'v1', reviewerId: 'rev', reviewedAt: { seconds: 1_767_225_600, nanoseconds: 0 }
	}))
);
const correctIndexOf = (prompt: string) => bank.find((b) => b.prompt === prompt)!.correctIndex;

test.beforeEach(async ({ page }) => {
	// speechSynthesis in headless Chrome never reports an end: finish immediately.
	await page.addInitScript(() => {
		if (window.speechSynthesis) window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => void setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 5);
	});
});

async function answerAll(page: Page, wrongEvery = 0) {
	for (let n = 0; n < 30; n++) {
		if (await page.getByTestId('pt-finish').isVisible()) return;
		const prompt = page.getByTestId('pt-prompt');
		if (!(await prompt.isVisible().catch(() => false))) {
			await page.waitForTimeout(100);
			continue;
		}
		const text = (await prompt.innerText()).trim();
		const idx = correctIndexOf(text);
		const opts = page.getByTestId('pt-option');
		await expect(opts.first()).toBeEnabled({ timeout: 5000 });
		await opts.nth(wrongEvery && n % wrongEvery === 0 ? (idx + 1) % 4 : idx).click();
		await expect(page.getByTestId('pt-prompt')).not.toHaveText(text, { timeout: 5000 }).catch(() => undefined);
	}
}

test.describe('/placement-test', () => {
	test('guests are asked to sign in', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"es"'));
		await page.goto('/placement-test?lang=es&level=A1');
		await expect(page.getByTestId('pt-guest')).toBeVisible();
	});

	test('an adaptive test over the reviewed bank ends in a calibrated level, saved as profile + attempt, then updates languageLevels', async ({ page }) => {
		await seedFake(page, seed({ placementBanks: { es: bank } }));
		await page.goto('/placement-test?lang=es&level=A1');
		await expect(page.getByTestId('pt-prompt')).toBeVisible();
		await answerAll(page, 5);
		await expect(page.getByTestId('pt-level')).toBeVisible();
		const total = (await fake(page)).placementSaves[0].attempt.responses.length;
		expect(total).toBeGreaterThanOrEqual(12);
		expect(total).toBeLessThanOrEqual(20);
		const save = (await fake(page)).placementSaves;
		expect(save).toHaveLength(1);
		expect(save[0]).toMatchObject({ uid: 'u1', code: 'es' });
		expect(save[0].profile).toMatchObject({ language: 'es', calibrationSource: 'reviewed_item_bank', bankVersion: 'v1' });
		expect(Object.keys(save[0].profile.domains)).toEqual(['vocabulary', 'grammar', 'reading', 'listening']);
		expect(save[0].attempt.responses[0]).toHaveProperty('responseTimeMs');
		await expect(page.getByTestId('pt-skill')).toHaveCount(4);
		await expect(page.getByTestId('pt-correct')).toHaveText(String(save[0].attempt.responses.filter((r: any) => r.correct).length));
		const level = (await page.getByTestId('pt-level').innerText()).trim();
		expect(level.length).toBeGreaterThan(0);
		await page.getByTestId('pt-finish').click();
		await expect(page).toHaveURL(/\/home$/);
		const upd = (await fake(page)).profileUpdates;
		// the key is the current language lower-cased, the other keys are kept lower-cased too (AuthLanguageLevelChanged)
		expect(upd[0].fields.languageLevels).toMatchObject({ spanish: expect.stringMatching(/^(a1|a2|b1|b2|c1|c2)$/), fr: 'b1' });
		expect(upd[0].fields.languageLevels).not.toHaveProperty('Spanish');
	});

	test('a language without enough reviewed items is unavailable: the person starts at the chosen level, saved as a learner-selected prior', async ({ page }) => {
		await seedFake(page, seed({ placementBanks: { es: bank.slice(0, 10) } }));
		await page.goto('/placement-test?lang=es&level=B1');
		await expect(page.getByTestId('pt-unavailable')).toBeVisible();
		await page.getByTestId('pt-start-selected').click();
		await expect(page).toHaveURL(/\/home$/);
		const f = await fake(page);
		expect(f.placementPriors).toHaveLength(1);
		expect(f.placementPriors[0]).toMatchObject({ uid: 'u1', code: 'es', doc: { language: 'es', overallLevel: 'B1', calibrationSource: 'learner_selected_start', isProvisional: true, overallConfidence: 0 } });
		expect(f.profileUpdates[0].fields.languageLevels.spanish).toBe('b1');
	});

	test('unreviewed and malformed items are never used', async ({ page }) => {
		const dirty = bank.map((b) => ({ ...b, reviewStatus: 'aiCandidate' }));
		await seedFake(page, seed({ placementBanks: { es: dirty } }));
		await page.goto('/placement-test?lang=es&level=A1');
		await expect(page.getByTestId('pt-unavailable')).toBeVisible();
	});

	test('a failing bank load shows the error with Try again', async ({ page }) => {
		await seedFake(page, seed({ placementBankFail: true }));
		await page.goto('/placement-test?lang=es&level=A1');
		await expect(page.getByTestId('pt-error')).toBeVisible();
		await expect(page.getByTestId('pt-retry')).toBeVisible();
	});

	test('accessibility: axe finds no WCAG A/AA violations while answering', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed({ placementBanks: { es: bank } }));
		await page.goto('/placement-test?lang=es&level=A1');
		await expect(page.getByTestId('pt-prompt')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
	const lessonCard = (id: string) => ({ id, title: `Lesson ${id}`, language: 'es', type: 'video', owner: 'system_course', imageUrl: null, difficulty: 'A1', genre: '', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: null, createdAtKind: 'missing', mediaKind: 'video' });

	test('the result recommends a perfect first lesson (the app\'s SmartRecommender), which saves the level and opens the lesson', async ({ page }) => {
		await page.route('**/catalog/cards/es/pool.json', (r) => r.fulfill({ json: [lessonCard('es_first')] }));
		await page.route('**/catalog/cards/es/all.json', (r) => r.fulfill({ json: [lessonCard('es_first')] }));
		await seedFake(page, seed({ placementBanks: { es: bank } }));
		await page.goto('/placement-test?lang=es&level=A1');
		await answerAll(page, 5);
		const first = page.getByTestId('pt-first-lesson');
		await expect(first).toBeVisible();
		await expect(first.getByRole('heading', { name: 'Perfect first lesson for you' })).toBeVisible();
		await expect(first).toContainText('Lesson es_first');
		await expect(first).toContainText('placement, this lesson will help you bridge any gaps.');
		await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
		expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
		await page.getByTestId('pt-first-start').click();
		await expect(page).toHaveURL(/\/lesson\/es_first$/);
		const upd = (await fake(page)).profileUpdates;
		expect(upd[0].fields.languageLevels).toMatchObject({ spanish: expect.stringMatching(/^(a1|a2|b1|b2|c1|c2)$/) });
	});

	test('the first lesson is chosen among every lesson of the language, not only the pool', async ({ page }) => {
		await page.route('**/catalog/cards/es/pool.json', (r) => r.fulfill({ json: [] }));
		await page.route('**/catalog/cards/es/all.json', (r) => r.fulfill({ json: [lessonCard('es_only_in_all')] }));
		await seedFake(page, seed({ placementBanks: { es: bank } }));
		await page.goto('/placement-test?lang=es&level=A1');
		await answerAll(page, 5);
		await expect(page.getByTestId('pt-first-lesson')).toContainText('Lesson es_only_in_all');
	});

	test('without lessons for the language the result has no first lesson card', async ({ page }) => {
		await page.route('**/catalog/cards/es/pool.json', (r) => r.fulfill({ json: [] }));
		await page.route('**/catalog/cards/es/all.json', (r) => r.fulfill({ json: [] }));
		await seedFake(page, seed({ placementBanks: { es: bank } }));
		await page.goto('/placement-test?lang=es&level=A1');
		await answerAll(page, 5);
		await expect(page.getByTestId('pt-level')).toBeVisible();
		await expect(page.getByTestId('pt-first-lesson')).toHaveCount(0);
	});
});
