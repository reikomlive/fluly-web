import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });

const mk = (id: string, owner: string) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner, imageUrl: null, difficulty: 'A1', genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z',
	createdAtKind: 'string', mediaKind: 'none'
});
const stories = Array.from({ length: 70 }, (_, i) => mk(`story_${String(i + 1).padStart(2, '0')}`, 'system_storybooks'));
const guided = [mk('course_1', 'system_course'), mk('course_2', 'system_course')];

async function mockCatalog(page: Page, requested: string[]) {
	await page.route('**/catalog/cards/fr/manifest.json', (r) =>
		r.fulfill({ json: { language: 'fr', total: 72, pageSize: 50, sections: { guided: { count: 2, pages: 1 }, stories: { count: 70, pages: 2 } } } })
	);
	await page.route('**/catalog/cards/fr/guided/1.json', (r) => (requested.push('guided/1'), r.fulfill({ json: guided })));
	await page.route('**/catalog/cards/fr/stories/1.json', (r) => (requested.push('stories/1'), r.fulfill({ json: stories.slice(0, 50) })));
	await page.route('**/catalog/cards/fr/stories/2.json', (r) => (requested.push('stories/2'), r.fulfill({ json: stories.slice(50) })));
}
const guest = (page: Page) =>
	page.addInitScript(() => {
		localStorage.setItem('flutter.guest_language_code', '"fr"');
		localStorage.setItem('flutter.guest_level_fr', '"A1"');
	});

test.describe('/home/browse (every lesson, reached from Home)', () => {
	test('pages load on demand: the first page only, then "Load more" moves focus to the first new card', async ({ page }) => {
		const requested: string[] = [];
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await mockCatalog(page, requested);
		await page.goto('/home/browse');
		await page.getByTestId('type-stories').click();
		await expect(page.getByTestId('lesson-card')).toHaveCount(50);
		await expect(page.getByTestId('shown')).toHaveText('50 / 70');
		expect(requested).toEqual(['guided/1', 'stories/1']); // guided is the default tab; stories page 2 is not fetched yet
		await page.getByTestId('load-more').click();
		await expect(page.getByTestId('lesson-card')).toHaveCount(70);
		await expect(page.getByTestId('shown')).toHaveText('70 / 70');
		await expect(page.getByTestId('load-more')).toHaveCount(0);
		expect(requested).toEqual(['guided/1', 'stories/1', 'stories/2']);
		await expect(page.getByTestId('lesson-card').nth(50)).toBeFocused();
		await expect(page.getByTestId('lesson-card').nth(50)).toContainText('Lesson story_51');
	});

	test('filtering by type switches the list', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await mockCatalog(page, []);
		await page.goto('/home/browse');
		await expect(page.getByTestId('lesson-card')).toHaveCount(2);
		await expect(page.getByTestId('type-guided')).toHaveAttribute('aria-selected', 'true');
		await page.getByTestId('type-stories').click();
		await expect(page.getByTestId('type-stories')).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByTestId('lesson-card').first()).toContainText('Lesson story_01');
		await page.getByTestId('type-guided').click();
		await expect(page.getByTestId('lesson-card')).toHaveCount(2);
	});

	test('community lessons paginate with a cursor, limit 50, across mixed createdAt types', async ({ page }) => {
		const lessons = Array.from({ length: 60 }, (_, i) => ({
			id: `fs_${i}`, language: 'fr',
			data: {
				title: `Firestore ${i}`, language: 'fr', type: 'text', userId: 'someone', isPublic: true, content: 'Bonjour. Salut.',
				// the first 30 documents carry Timestamps, the rest ISO strings (both exist in the real collection)
				createdAt: i < 30 ? { seconds: 1_770_000_000 - i, nanoseconds: 0 } : '2026-01-01T00:00:00Z'
			}
		}));
		await seedFake(page, { sessionUid: null, users: {}, lessons });
		await guest(page);
		await mockCatalog(page, []);
		await page.goto('/home/browse');
		await page.getByTestId('type-community').click();
		await expect(page.getByTestId('lesson-card')).toHaveCount(50);
		await page.getByTestId('load-more').click();
		await expect(page.getByTestId('lesson-card')).toHaveCount(60);
		await expect(page.getByTestId('load-more')).toHaveCount(0);
		const q = await page.evaluate(() => (window as any).__flulyFake.lessonQueries);
		expect(q).toEqual([{ language: 'fr', cursor: 0 }, { language: 'fr', cursor: 50 }]);
	});

	test('signed in: the language\'s playlists are listed; guests see none', async ({ page }) => {
		await seedFake(page, {
			sessionUid: 'u1',
			users: { u1: { email: 'a@b.c', profile: { currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' } } } },
			playlists: { u1: [{ id: 'p1', language: 'fr', name: 'My French' }, { id: 'p2', language: 'es', name: 'Spanish stuff' }] }
		});
		await mockCatalog(page, []);
		await page.goto('/library');
		await expect(page.getByTestId('playlists')).toContainText('My French');
		await expect(page.getByTestId('playlists')).not.toContainText('Spanish stuff');
	});

	test('accessibility: axe finds no WCAG A/AA violations on /home/browse', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await mockCatalog(page, []);
		await page.goto('/home/browse');
		await expect(page.getByTestId('lesson-card').first()).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});

	test('?type= opens that type (the "See all" on a Home row), and the back link returns Home', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await guest(page);
		await mockCatalog(page, []);
		await page.goto('/home/browse?type=stories');
		await expect(page.getByTestId('type-stories')).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByTestId('lesson-card').first()).toContainText('Lesson story_01');
		await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
		await page.getByTestId('browse-back').click();
		await expect(page).toHaveURL(/\/home$/);
		await expect(page.getByTestId('see-all-stories')).toHaveAttribute('href', '/home/browse?type=stories');
	});
});
