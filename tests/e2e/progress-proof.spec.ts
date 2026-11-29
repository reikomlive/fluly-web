import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'es', targetLanguages: ['es'], languageLevels: { es: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const ago = (days: number) => ({ seconds: Math.floor(Date.now() / 1000) - days * 86400, nanoseconds: 0 });
const ev = (id: string, ability: string, score: number, days: number, o: Record<string, unknown> = {}) => ({ id, data: { userId: 'u1', language: 'es', ability, score, reliability: 0.9, occurredAt: ago(days), source: 'sentence_quiz', sourceId: 'q', description: `Evidence ${id}`, taskId: null, metadata: {}, ...o } });
const word = (w: string, status: number) => ({ word: w, language: 'es', translation: 'x', status, lastReviewed: new Date().toISOString(), createdAt: new Date().toISOString(), userId: 'u1' });
const DOMAINS = ['vocabulary', 'grammar', 'reading', 'listening'] as const;
const bank = DOMAINS.flatMap((d) => Array.from({ length: 8 }, (_, i) => ({ id: `${d[0]}${i}`, language: 'es', domain: d, format: d === 'listening' ? 'listeningMultipleChoice' : 'multipleChoice', difficulty: -2.5 + i * 0.7, discrimination: 1.2, prompt: `${d} ${i}`, passage: null, audioText: d === 'listening' ? 'hola' : null, options: ['a', 'b', 'c', 'd'], correctIndex: 0, reviewStatus: 'approvedHuman', bankVersion: 'v1', reviewerId: 'r', reviewedAt: ago(100) })));
const attempts = [
	{ completedAt: ago(60), bankVersion: 'v1', overallLevel: 'A1', overallTheta: -1.2, domains: { vocabulary: { level: 'A1', theta: -1 }, grammar: { level: 'A1', theta: -1.5 } } },
	{ completedAt: ago(2), bankVersion: 'v1', overallLevel: 'A2', overallTheta: -0.4, domains: { vocabulary: { level: 'A2', theta: -0.2 }, grammar: { level: 'A1', theta: -0.9 } } }
];
const base = (extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, vocab: { u1: { a: word('uno', 3), b: word('dos', 5) } }, ...extra });

test.describe('/progress: measured progress, mastery and the week', () => {
	test('learning proof: first against latest, the weakest skill, and no retake while the latest is recent', async ({ page }) => {
		await seedFake(page, base({ placementAttempts: { 'u1:es': attempts }, placementBanks: { es: bank } }));
		await page.goto('/progress');
		await expect(page.getByTestId('lp-level')).toHaveText('Assessed level: A1 → A2 over 58 days.');
		await expect(page.getByTestId('lp-skill').first()).toContainText('A1 → A2');
		await expect(page.getByTestId('lp-practice')).toHaveText('Practice Grammar');
		await expect(page.getByTestId('lp-assess')).toHaveCount(0); // a retake is due after 30 days
	});
	test('no assessment yet: offers a baseline assessment when the bank is big enough, says so when it is not', async ({ page }) => {
		await seedFake(page, base({ placementBanks: { es: bank } }));
		await page.goto('/progress');
		await expect(page.getByTestId('lp-assess')).toHaveText('Take a baseline assessment');
		await seedFake(page, base({ placementBanks: { es: bank.slice(0, 6) } }));
		await page.goto('/progress');
		await expect(page.getByTestId('lp-unavailable')).toBeVisible();
	});
	test('a retake is offered when the latest assessment is old', async ({ page }) => {
		await seedFake(page, base({ placementAttempts: { 'u1:es': [{ ...attempts[0], completedAt: ago(45) }] }, placementBanks: { es: bank } }));
		await page.goto('/progress');
		await expect(page.getByTestId('lp-assess')).toHaveText('Retake the assessment');
	});
	test('mastery dashboard: abilities with confidence labels, can-dos from the evidence, recent evidence', async ({ page }) => {
		const docs = [ev('r1', 'readingComprehension', 0.9, 1, { taskId: 'read_short_text' }), ev('r2', 'readingComprehension', 0.85, 2, { taskId: 'read_short_text' }), ev('r3', 'readingComprehension', 0.8, 3, { taskId: 'read_short_text' }), ev('r4', 'readingComprehension', 0.9, 4, { taskId: 'read_short_text' }), ev('old', 'grammarPatterns', 0.5, 5, { source: 'reading_completion' })];
		await seedFake(page, base({ masteryDocs: { u1: docs } }));
		await page.goto('/progress');
		await expect(page.getByTestId('ms-ability')).toHaveCount(8);
		await expect(page.getByTestId('ms-achieved')).toHaveCount(1);
		await expect(page.getByTestId('ms-achieved')).toContainText('You can understand the main idea of a short, familiar text.');
		await expect(page.getByTestId('ms-evidence').first()).toContainText('Evidence r1');
		// the old completion record does not count toward mastery
		await expect(page.getByTestId('ms-evidence')).toHaveCount(4);
	});
	test('mastery with no evidence says it is building the first can-do', async ({ page }) => {
		await seedFake(page, base());
		await page.goto('/progress');
		await expect(page.getByTestId('ms-cando')).toContainText('Building your first verified can-do');
	});
	test('this week: totals and bars from the activity log, toggle between minutes and XP', async ({ page }) => {
		const d = new Date();
		const id = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
		await seedFake(page, base({ activityLogs: { [`u1:${id}`]: { totalXP: 70, totalMinutes: 15, lessonsInteracted: ['a'] } } }));
		await page.goto('/progress');
		await expect(page.getByTestId('wk-totals')).toHaveText('70 XP · 15 min · 1 days active');
		await expect(page.getByTestId('wk-day')).toHaveCount(7);
		await expect(page.locator('[data-testid="wk-day"][data-value="15"]')).toHaveCount(1);
		await page.getByTestId('wk-toggle').click();
		await expect(page.locator('[data-testid="wk-day"][data-value="70"]')).toHaveCount(1);
	});
	test('axe', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, base({ placementAttempts: { 'u1:es': attempts }, masteryDocs: { u1: [ev('r1', 'readingComprehension', 0.9, 1)] } }));
		await page.goto('/progress');
		await expect(page.getByTestId('ms-ability').first()).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
