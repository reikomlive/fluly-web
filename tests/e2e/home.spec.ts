import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });

const card = (id: string, difficulty: string, owner: string, extra: Record<string, unknown> = {}) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner, imageUrl: null, difficulty, genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z',
	createdAtKind: 'string', mediaKind: 'none', sample: 'bonjour le monde', ...extra
});
const CARDS = [
	card('a1_story', 'A1', 'system_storybooks'),
	card('b1_course', 'B1', 'system_course', { mediaKind: 'video', type: 'video' }),
	card('b2_pod', 'B2', 'system_podcast', { mediaKind: 'audio', type: 'audio', durationSeconds: 600 }),
	card('a2_story', 'A2', 'system_storybooks')
];
/** Serves the split catalog layout: manifest, pool and one head per section (library pages are mocked in library.spec). */
const mockCards = async (page: Page, lang = 'fr', data: unknown = CARDS) => {
	const cards = data as typeof CARDS;
	const sec = (c: (typeof CARDS)[number]) => ({ system_course: 'guided', system: 'guided', system_podcast: 'audio', system_storybooks: 'stories', system_native: 'native' } as Record<string, string>)[c.owner] ?? 'other';
	const sections: Record<string, { count: number; pages: number }> = {};
	for (const c of cards) (sections[sec(c)] ??= { count: 0, pages: 1 }).count++;
	await page.route(`**/catalog/cards/${lang}/manifest.json`, (r) => r.fulfill({ json: { language: lang, total: cards.length, pageSize: 50, sections } }));
	await page.route(`**/catalog/cards/${lang}/pool.json`, (r) => r.fulfill({ json: cards }));
	await page.route(`**/catalog/cards/${lang}/all.json`, (r) => r.fulfill({ json: cards }));
	for (const s of Object.keys(sections)) {
		await page.route(`**/catalog/cards/${lang}/${s}/head.json`, (r) => r.fulfill({ json: cards.filter((c) => sec(c) === s) }));
	}
};

const guest = (page: Page, level = 'A1') =>
	page.addInitScript((lv) => {
		localStorage.setItem('flutter.guest_language_code', '"fr"');
		localStorage.setItem('flutter.guest_level_fr', JSON.stringify(lv));
	}, level);

test.describe('/home', () => {
	test('guest: today\'s lesson is ranked for the chosen level, banner, tabs and content rows', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page, 'A1');
		await mockCards(page);
		await page.goto('/home');
		await expect(page.getByTestId('learning-language')).toContainText('French');
		await expect(page.getByTestId('learning-language')).toContainText('A1');
		await expect(page.getByTestId('guest-banner')).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
		await expect(page.getByTestId('plan-lesson')).toContainText('Lesson a1_story');
		await expect(page.getByTestId('row-stories')).toContainText('Lesson a2_story');
		await expect(page.getByTestId('row-guided')).toContainText('Lesson b1_course');
		await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
		await expect(page.getByTestId('lesson-card').first()).toHaveAttribute('href', /^\/lesson\//);
	});

	test('signed in: no guest banner and the ranking follows the profile level', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'B1' } } } } });
		await mockCards(page);
		await page.goto('/home');
		await expect(page.getByTestId('plan-lesson')).toContainText('Lesson b1_course');
		await expect(page.getByTestId('guest-banner')).toHaveCount(0);
		await expect(page.getByTestId('learning-language')).toContainText('B1');
	});

	test('Today continues the lesson saved under the shared resume key', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await page.addInitScript(() => localStorage.setItem('flutter.lesson_resume_v1:guest:fr', JSON.stringify(['a2_story', '0', '4000'])));
		await mockCards(page);
		await page.goto('/home');
		await expect(page.getByTestId('plan-lesson')).toContainText('Lesson a2_story');
		await expect(page.getByTestId('plan-cta')).toHaveText('Continue lesson');
		await expect(page.getByTestId('plan-cta')).toHaveAttribute('href', '/lesson/a2_story');
	});

	test('?tab= URL state: library and review open their routes, admin goes to /admin (which sends non-admins to the start page)', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await mockCards(page);
		await page.goto('/home?tab=library');
		await expect(page).toHaveURL(/\/library$/);
		await page.goto('/home?tab=admin');
		await expect(page).not.toHaveURL(/admin/);
		await page.goto('/home?tab=review'); // ported: the vocabulary review lives here now
		await expect(page).toHaveURL(/\/vocabulary$/);
	});

	test('a language with no bundled content says so instead of failing', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ status: 404, body: '' }));
		await page.goto('/home');
		await expect(page.getByTestId('no-content')).toBeVisible();
	});

	test('a card opens the lesson with client-side navigation and the reader works there', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await mockCards(page, 'fr', [card('fx_story_en', 'A1', 'system_storybooks', { title: 'The Tall Man' })]);
		await page.goto('/home');
		await page.getByTestId('lesson-card').first().click();
		await expect(page).toHaveURL(/\/lesson\/fx_story_en$/);
		await expect(page.locator('h1')).toHaveText('The Tall Man');
	});

	test('accessibility: axe finds no WCAG A/AA violations on /home', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await mockCards(page);
		await page.goto('/home');
		await expect(page.getByTestId('guest-banner')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('/home filters and community preview', () => {
	const signedIn = { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' } } } } };
	const ts = (secAgo: number) => ({ seconds: Math.floor(Date.now() / 1000) - secAgo, nanoseconds: 0 });
	const shared = (id: string, title: string, difficulty: string) => ({ id, data: { title, language: 'fr', type: 'text', content: 'Bonjour.', sentences: ['Bonjour.'], isPublic: true, userId: 'author1', likes: 0, commentCount: 0, difficulty, createdAt: ts(100) } });

	test('the filter dialog narrows the feed by content type and level, Reset brings the normal feed back', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page, 'A1');
		await mockCards(page, 'fr', [card('a1_story', 'beginner', 'system_storybooks'), card('b1_course', 'intermediate', 'system_course', { mediaKind: 'video', type: 'video' }), card('b2_pod', 'beginner', 'system_podcast', { mediaKind: 'audio', type: 'audio', durationSeconds: 600 }), card('c_story', 'advanced', 'system_storybooks')]);
		await page.goto('/home');
		await expect(page.getByTestId('see-library')).toBeVisible();
		await page.getByTestId('hf-open').click();
		await page.getByTestId('hf-global-Audio').click();
		await expect(page.getByTestId('hf-results').getByTestId('lesson-card')).toHaveCount(1);
		await expect(page.getByTestId('hf-results')).toContainText('Lesson b2_pod');
		await expect(page.getByTestId('see-library')).toHaveCount(0);
		await page.getByTestId('hf-open').click();
		await page.getByTestId('hf-global-All').click();
		await page.getByTestId('hf-open').click();
		await page.getByTestId('hf-level-A2').click();
		await expect(page.getByTestId('hf-results').getByTestId('lesson-card')).toHaveCount(2); // A2 is beginner
		await page.getByTestId('hf-open').click();
		await page.getByTestId('hf-genre-science').click();
		await expect(page.getByTestId('hf-none')).toBeVisible();
		await page.getByTestId('hf-clear').click(); // the empty state's own way out
		await expect(page.getByTestId('see-library')).toBeVisible();
		await page.getByTestId('hf-open').click();
		await page.getByTestId('hf-global-Audio').click();
		await expect(page.getByTestId('hf-results')).toBeVisible();
		await page.getByTestId('hf-reset').click();
		await expect(page.getByTestId('see-library')).toBeVisible();
	});

	test('the filters count and list lessons that are only in all.json', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page, 'A1');
		const pool = [card('a1_story', 'beginner', 'system_storybooks')];
		await mockCards(page, 'fr', pool);
		await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: [...pool, card('late_pod1', 'beginner', 'system_podcast', { mediaKind: 'audio', type: 'audio' }), card('late_pod2', 'beginner', 'system_podcast', { mediaKind: 'audio', type: 'audio' })] }));
		await page.goto('/home');
		await expect(page.getByTestId('see-library')).toBeVisible();
		await page.getByTestId('hf-open').click();
		await page.getByTestId('hf-global-Audio').click();
		await expect(page.getByTestId('hf-open')).toContainText('2 lessons');
		await expect(page.getByTestId('hf-results').getByTestId('lesson-card')).toHaveCount(2);
	});

	test('signed in: community lessons are ranked for the person and shown as a row that links to the community', async ({ page }) => {
		await seedFake(page, { ...signedIn, communityLessons: { fr: [shared('s1', 'Hard one', 'advanced'), shared('s2', 'Easy one', 'beginner')] } });
		await mockCards(page);
		await page.goto('/home');
		const row = page.getByTestId('row-community');
		await expect(row.getByTestId('lesson-card')).toHaveCount(2);
		await expect(row.getByTestId('lesson-card').first()).toContainText('Easy one');
		await expect(page.getByTestId('community-preview').getByRole('link', { name: 'Community lessons' })).toHaveAttribute('href', '/community/feed');
	});

	test('no shared lessons, or a guest: no community row', async ({ page }) => {
		await seedFake(page, signedIn);
		await mockCards(page);
		await page.goto('/home');
		await expect(page.getByTestId('see-library')).toBeVisible();
		await expect(page.getByTestId('community-preview')).toHaveCount(0);
		await seedFake(page, { sessionUid: null, users: {}, communityLessons: { fr: [shared('s1', 'x', 'beginner')] } });
		await guest(page);
		await page.goto('/home');
		await expect(page.getByTestId('see-library')).toBeVisible();
		await expect(page.getByTestId('community-preview')).toHaveCount(0);
	});

	test('axe with the filter dialog open', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, signedIn);
		await mockCards(page);
		await page.goto('/home');
		await page.getByTestId('hf-open').click();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('/home thumbnails', () => {
	test('a loaded thumbnail fades in (the shimmer stops and the picture is visible)', async ({ page }) => {
		const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
		await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ contentType: 'image/png', body: png }));
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page, 'A1');
		await mockCards(page, 'fr', [card('yt_AAAAAAAAAAA', 'A1', 'system_native', { mediaKind: 'video', type: 'video' }), card('a1_story', 'A1', 'system_storybooks')]);
		await page.goto('/home');
		const thumb = page.locator('.thumb', { has: page.locator('img[src*="AAAAAAAAAAA"]') }).first();
		await expect(thumb).toHaveAttribute('data-ready', '');
		await expect.poll(() => thumb.locator('img').evaluate((i) => getComputedStyle(i).opacity)).toBe('1');
	});
});
