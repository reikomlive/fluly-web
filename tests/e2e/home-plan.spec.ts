import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

// Wednesday 2 December 2026, 10:00 UTC (the browser clock is frozen to it).
const NOW = new Date('2026-12-02T10:00:00Z');
const sec = (d: Date) => ({ seconds: Math.floor(d.getTime() / 1000), nanoseconds: 0 });
const HOUR = 3_600_000;
const ago = (h: number) => new Date(NOW.getTime() - h * HOUR);

const card = (id: string, over: Record<string, unknown> = {}) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner: 'system_storybooks', imageUrl: null, difficulty: 'A1', genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: 360, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none', sample: 'bonjour', ...over
});
const CARDS = [card('a1_story'), card('a1_zeta'), card('pod_ep', { owner: 'system_podcast', type: 'audio', mediaKind: 'audio' }), card('a2_story', { difficulty: 'A2' })];
async function mock(page: Page, cards = CARDS) {
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: cards.length, pageSize: 50, sections: { stories: { count: cards.length, pages: 1 } } } }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: cards }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: cards }));
	await page.route('**/catalog/cards/fr/stories/head.json', (r) => r.fulfill({ json: cards }));
}
const word = (w: string, over: Record<string, unknown> = {}) => ({ word: w, baseForm: w, language: 'fr', translation: `t-${w}`, status: 1, timesEncountered: 1, reviewCount: 1, stability: 2, difficulty: 5, lastReviewed: ago(72).toISOString(), createdAt: ago(300).toISOString(), dueAt: ago(5).toISOString(), userId: 'u1', ...over });
const DUE = { a: word('a'), b: word('b') };
const DONE_REVIEW = { a: word('a', { timesEncountered: 3, lastReviewed: ago(1).toISOString(), dueAt: '2099-01-01T00:00:00.000Z' }), b: word('b', { timesEncountered: 2, lastReviewed: ago(2).toISOString(), dueAt: '2099-01-01T00:00:00.000Z' }) };
const LESSON_DONE = { lastLessonDate: sec(ago(1)), todayLessonsCompleted: 1 };
const SPOKE = { lastSpeakingPracticeDate: sec(ago(1)), todaySpeakingPracticesCompleted: 1 };
const seed = (doc: Record<string, unknown>, vocab: Record<string, unknown> = DUE) => ({
	sessionUid: 'u1',
	users: { u1: { email: 'a@b.c', profile: { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, doc } } },
	vocab: { u1: vocab }
});
const open = async (page: Page, s: unknown) => {
	await page.clock.setFixedTime(NOW);
	await seedFake(page, s);
	await mock(page);
	await page.goto('/home');
	await expect(page.getByTestId('today-plan')).toBeVisible();
};

test.describe('today plan', () => {
	test('lesson step: the best immersion lesson (never a podcast) with Start lesson', async ({ page }) => {
		await open(page, seed({}));
		const plan = page.getByTestId('today-plan');
		await expect(plan).toHaveAttribute('data-step', 'lesson');
		await expect(plan.getByTestId('plan-title')).toHaveText('Today');
		await expect(plan.getByTestId('plan-lesson')).toContainText('Lesson a1_story');
		await expect(plan.getByTestId('plan-lesson')).toContainText('A1 · 6 min');
		await expect(plan.getByTestId('plan-cta')).toHaveText('Start lesson');
		await expect(plan.getByTestId('plan-cta')).toHaveAttribute('href', '/lesson/a1_story');
		await expect(plan.getByTestId('plan-step-lesson')).toHaveAttribute('aria-current', 'step');
		await expect(page.getByRole('heading', { name: "Today's lesson" })).toHaveCount(0);
	});

	test('speaking step after the lesson: Practice speaking opens speaking practice on the lesson, Review sits beside it', async ({ page }) => {
		await open(page, seed(LESSON_DONE));
		const plan = page.getByTestId('today-plan');
		await expect(plan).toHaveAttribute('data-step', 'speaking');
		await expect(plan.getByTestId('plan-cta')).toHaveText('Practice speaking');
		await expect(plan.getByTestId('plan-step-lesson')).toHaveAttribute('data-done', 'true');
		await expect(plan.getByTestId('plan-review')).toHaveAttribute('href', '/vocabulary');
		await expect(plan.getByTestId('plan-cta')).toHaveAttribute('href', '/lesson/a1_story?speak=single');
	});

	test('vocabulary step: Review N words opens /vocabulary', async ({ page }) => {
		await open(page, seed({ ...LESSON_DONE, ...SPOKE }));
		const plan = page.getByTestId('today-plan');
		await expect(plan).toHaveAttribute('data-step', 'vocabulary');
		await expect(plan.getByTestId('plan-cta')).toHaveText('Review 2 words');
		await plan.getByTestId('plan-cta').click();
		await expect(page).toHaveURL(/\/vocabulary$/);
	});

	test('complete: every step done and the words reviewed', async ({ page }) => {
		await open(page, seed({ ...LESSON_DONE, ...SPOKE }, DONE_REVIEW));
		const plan = page.getByTestId('today-plan');
		await expect(plan.getByTestId('plan-title')).toHaveText('Daily plan complete — great work!');
		await expect(plan.getByTestId('plan-steps')).toHaveAttribute('aria-label', '3 of 3 steps done');
	});

	test('a started lesson comes first, and the pick is pinned under the shared day key', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('flutter.lesson_resume_v1:u1:fr', JSON.stringify(['a2_story', '1', '4000'])));
		await open(page, seed({}));
		const plan = page.getByTestId('today-plan');
		await expect(plan.getByTestId('plan-cta')).toHaveText('Continue lesson');
		await expect(plan.getByTestId('plan-cta')).toHaveAttribute('href', '/lesson/a2_story');
		const pins = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('flutter.today_plan_lesson_v3:')));
		expect(pins).toHaveLength(1);
		expect(pins[0][0]).toMatch(/^flutter\.today_plan_lesson_v3:u1:fr:A1:2:\d+:\d+:2026-12-02$/);
		expect(JSON.parse(pins[0][1])).toBe('a1_story'); // the day's pick; the resumable lesson only takes the button
	});

	test('a started lesson that is only in all.json shows as Continue lesson with its title', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('flutter.lesson_resume_v1:u1:fr', JSON.stringify(['deep_story', '1', '4000'])));
		await page.clock.setFixedTime(NOW);
		await seedFake(page, seed({}));
		await mock(page);
		await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: [...CARDS, card('deep_story', { title: 'The deep story' })] }));
		await page.goto('/home');
		const plan = page.getByTestId('today-plan');
		await expect(plan.getByTestId('plan-cta')).toHaveText('Continue lesson');
		await expect(plan.getByTestId('plan-cta')).toHaveAttribute('href', '/lesson/deep_story');
		await expect(plan.getByTestId('plan-lesson')).toContainText('The deep story');
	});

	test('the pin keeps the day\'s lesson when the ranking changes', async ({ page }) => {
		await open(page, seed({}));
		const [key] = (await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('flutter.today_plan_lesson_v3:')))) as string[];
		await page.evaluate((k) => localStorage.setItem(k, JSON.stringify('a1_zeta')), key);
		await page.reload();
		await expect(page.getByTestId('plan-lesson')).toContainText('Lesson a1_zeta');
	});

	test('guests get the lesson step only, in a card no wider than 560px', async ({ page }) => {
		await page.clock.setFixedTime(NOW);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => {
			localStorage.setItem('flutter.guest_language_code', '"fr"');
			localStorage.setItem('flutter.guest_level_fr', '"A1"');
		});
		await mock(page);
		await page.goto('/home');
		const plan = page.getByTestId('today-plan');
		await expect(plan.getByTestId('plan-cta')).toHaveText('Start lesson');
		await expect(plan.getByTestId('plan-steps')).toHaveCount(0);
		await expect(page.getByTestId('week-card')).toHaveCount(0);
		expect((await plan.boundingBox())!.width).toBeLessThanOrEqual(560);
		const pins = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('flutter.today_plan_lesson_v3:guest:fr:')));
		expect(pins).toHaveLength(1);
	});

	test('wide screens: Today and Your week side by side, two equal cards', async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 900 });
		await open(page, seed({}));
		await expect(page.getByTestId('week-card')).toBeVisible();
		const a = (await page.getByTestId('today-plan').boundingBox())!;
		const b = (await page.getByTestId('week-card').boundingBox())!;
		expect(Math.abs(a.y - b.y)).toBeLessThan(2);
		expect(Math.abs(a.width - b.width)).toBeLessThan(2);
		expect(b.x).toBeGreaterThan(a.x + a.width - 1);
	});

	test('phones: stacked, the week without a card background', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await open(page, seed({}));
		const a = (await page.getByTestId('today-plan').boundingBox())!;
		const b = (await page.getByTestId('week-card').boundingBox())!;
		expect(b.y).toBeGreaterThan(a.y + a.height - 1);
		expect(await page.getByTestId('week-card').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	});

	test('accessibility', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await open(page, seed({ ...LESSON_DONE }));
		await expect(page.getByTestId('week-count')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});
