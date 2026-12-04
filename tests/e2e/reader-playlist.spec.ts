import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { ready, seedFake, test } from './helpers';

// Playlists behave as on YouTube: a series or "Play all" opens the first lesson and starts it, the playlist sits beside the lesson (below it on
// narrow screens), and the reader stays centered either way.
test.use({ locale: 'en-US' });
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

const card = (id: string, extra: Record<string, unknown> = {}) => ({
	id, title: `Title ${id}`, language: 'en', type: 'audio', owner: 'system_podcast', imageUrl: null, difficulty: 'A1', genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: 60, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'audio', ...extra
});
const episode = (id: string, index: number) => card(id, { type: 'video', mediaKind: 'video', owner: 'system_native', seriesId: 's_demo', seriesTitle: 'Demo Series', seriesIndex: index, title: `Episode ${index}` });
const AUDIO = [card('fx_audio_en', { title: 'Audio Lesson' }), card('fx_audio_2', { title: 'Second Audio' })];
const EPISODES = [episode('fs_other', 3), episode('fs_video', 2), episode('fs_first', 1)];
const SEC: Record<string, string> = { system_podcast: 'audio', system_native: 'native' };
const profile = { currentLanguage: 'en', nativeLanguage: 'es', targetLanguages: ['en'], languageLevels: { en: 'A1' }, displayName: 'Ana', email: 'a@b.c' };

async function mockCatalog(page: Page, pool: ReturnType<typeof card>[]) {
	const sections: Record<string, { count: number; pages: number }> = {};
	for (const c of pool) {
		const s = (sections[SEC[c.owner]] ??= { count: 0, pages: 1 });
		s.count++;
	}
	await page.route('**/catalog/cards/en/manifest.json', (r) => r.fulfill({ json: { language: 'en', total: pool.length, pageSize: 50, sections } }));
	await page.route('**/catalog/cards/en/pool.json', (r) => r.fulfill({ json: pool }));
	await page.route('**/catalog/cards/en/all.json', (r) => r.fulfill({ json: pool }));
	await page.route('**/catalog/cards/en/pool-words.json', (r) => r.fulfill({ json: {} }));
	await page.route('**/catalog/cards/en/*/head.json', (r) => r.fulfill({ json: pool.filter((c) => SEC[c.owner] === r.request().url().split('/').at(-2)) }));
	await page.route(/\/catalog\/cards\/en\/\w+\/\d+\.json$/, (r) => r.fulfill({ json: pool.filter((c) => SEC[c.owner] === r.request().url().split('/').at(-2)) }));
	await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204 }));
}
const signedIn = (page: Page) => seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
const panel = (page: Page) => page.getByTestId('playlist-panel');
const box = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const center = (b: { x: number; width: number }) => b.x + b.width / 2;

test.describe('opening a playlist', () => {
	test('a series on Home opens its first episode and starts playing, with the episodes beside it', async ({ page }) => {
		await mockCatalog(page, EPISODES);
		await signedIn(page);
		await page.goto('/home');
		await page.evaluate(() => ((window as any).__noReload = 'same-document'));
		await page.getByTestId('row-native').locator('a[data-testid="lesson-card"]').first().click();
		await expect(page).toHaveURL(/\/lesson\/fs_first(\?|$)/);
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		expect(await page.evaluate(() => (window as any).__noReload)).toBe('same-document');
		expect(new URL(page.url()).searchParams.has('play')).toBe(false);
		await expect(panel(page)).toBeVisible();
		await expect(page.getByTestId('playlist-title')).toHaveText('Demo Series');
		await expect(page.getByTestId('playlist-position')).toHaveText('1 / 3');
		await expect(page.getByTestId('series-episode').first()).toHaveAttribute('aria-current', 'page');
	});

	test('a series card with modifier keys keeps working as a link', async ({ page }) => {
		await mockCatalog(page, EPISODES);
		await signedIn(page);
		await page.goto('/home');
		const popup = page.context().waitForEvent('page');
		await page.getByTestId('row-native').locator('a[data-testid="lesson-card"]').first().click({ modifiers: ['ControlOrMeta'] });
		expect((await popup).url()).toContain('/lesson/fs_other');
	});

	test('Play all opens the first lesson without a reload, starts it and shows the playlist; a row keeps the playlist', async ({ page }) => {
		await mockCatalog(page, AUDIO);
		await signedIn(page);
		await page.goto('/playlist/audio?lang=en');
		await expect(page.getByTestId('lesson-card')).toHaveCount(2);
		// a row opens its lesson with the playlist context
		await expect(page.getByTestId('lesson-card').nth(1)).toHaveAttribute('href', '/lesson/fx_audio_2?list=audio&listlang=en');
		await page.evaluate(() => ((window as any).__noReload = 'same-document'));
		await page.getByTestId('pl-play').click();
		await expect(page).toHaveURL(/\/lesson\/fx_audio_en\?list=audio&listlang=en$/);
		expect(await page.evaluate(() => (window as any).__noReload)).toBe('same-document');
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		await expect(panel(page)).toBeVisible();
		await expect(page.getByTestId('playlist-title')).toHaveText('Podcasts and audio');
		await expect(page.getByTestId('playlist-count')).toHaveText('2 Lessons');
		await expect(page.getByTestId('playlist-position')).toHaveText('1 / 2');
		await expect(page.getByTestId('playlist-next')).toContainText('Second Audio');
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/lesson\/fx_audio_en$/);
		// a row of the panel: client navigation, the panel stays and the highlight moves
		await page.getByTestId('series-episode').nth(1).click();
		await expect(page).toHaveURL(/\/lesson\/fx_audio_2\?list=audio&listlang=en$/);
		expect(await page.evaluate(() => (window as any).__noReload)).toBe('same-document');
		await expect(page.getByTestId('playlist-position')).toHaveText('2 / 2');
		await expect(page.getByTestId('series-episode').nth(1)).toHaveAttribute('aria-current', 'page');
		await expect(page.getByTestId('playlist-next')).toHaveCount(0);
	});

	test('a section playlist shows the real total and Next works past the first page', async ({ page }) => {
		const many = Array.from({ length: 120 }, (_, i) => card(i === 49 ? 'fx_audio_en' : `pod${String(i).padStart(3, '0')}`, { title: `Pod ${i}` }));
		await mockCatalog(page, many.slice(0, 3));
		await page.route('**/catalog/cards/en/all.json', (r) => r.fulfill({ json: many }));
		await signedIn(page);
		await page.goto('/lesson/fx_audio_en?list=audio&listlang=en');
		await expect(panel(page)).toBeVisible();
		await expect(page.getByTestId('playlist-count')).toHaveText('120 Lessons');
		await expect(page.getByTestId('playlist-position')).toHaveText('50 / 120');
		await expect(page.getByTestId('playlist-next')).toContainText('Pod 50');
		await expect(page.getByTestId('playlist-next')).toHaveAttribute('href', '/lesson/pod050?list=audio&listlang=en');
		await expect(page.getByTestId('series-episode')).toHaveCount(120);
	});

	test('a lesson opened from a playlist row (not Play all) does not start by itself', async ({ page }) => {
		await mockCatalog(page, AUDIO);
		await signedIn(page);
		await page.goto('/playlist/audio?lang=en');
		await page.getByTestId('lesson-card').first().click();
		await expect(page).toHaveURL(/\/lesson\/fx_audio_en\?list=audio/);
		await expect(panel(page)).toBeVisible();
		await expect(page.getByTestId('play')).toHaveAccessibleName('Play');
	});

	test('a text lesson also shows the playlist; the reload keeps it', async ({ page }) => {
		await mockCatalog(page, [card('fx_story_en', { type: 'text', mediaKind: 'none', title: 'The Tall Man' }), ...AUDIO]);
		await page.goto('/lesson/fx_story_en?list=audio&listlang=en');
		await ready(page);
		await expect(panel(page)).toBeVisible();
		await expect(page.getByTestId('series-episode')).toHaveCount(3);
		await expect(page.getByTestId('playlist-position')).toHaveText('1 / 3');
		await page.reload();
		await ready(page);
		await expect(panel(page)).toBeVisible();
	});

	test('a series video that is not in the pool lists every episode from the series file, with the Playlist button', async ({ page }) => {
		// fs_video is in no pool: the pool is only a sample of the catalog, the series file has all the episodes.
		await mockCatalog(page, AUDIO);
		const all = [1, 2, 3, 4].map((i) => episode(i === 2 ? 'fs_video' : `fs_ep${i}`, i));
		await page.route('**/catalog/series/en/s_demo.json', (r) => r.fulfill({ json: all }));
		await page.goto('/lesson/fs_video');
		await ready(page);
		await expect(page.getByTestId('playlist-toggle')).toBeVisible();
		await expect(panel(page)).toBeVisible();
		await expect(page.getByTestId('playlist-title')).toHaveText('Demo Series');
		await expect(page.getByTestId('series-episode')).toHaveCount(4);
		await expect(page.getByTestId('playlist-position')).toHaveText('2 / 4');
	});

	test('no playlist and no series: no panel', async ({ page }) => {
		await mockCatalog(page, AUDIO);
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.waitForTimeout(300);
		await expect(panel(page)).toHaveCount(0);
		await expect(page.locator('html')).not.toHaveAttribute('data-reader-list', '');
	});
});

test.describe('layout', () => {
	const lessonUrl = '/lesson/fx_audio_en?list=audio&listlang=en';
	const article = 'article.lesson';
	async function open(page: Page, url = lessonUrl) {
		await mockCatalog(page, AUDIO);
		await page.goto(url);
		await ready(page);
		await expect(panel(page)).toBeVisible();
		await settle(page);
	}

	test('1440px: the reader is as wide and as centered as without a playlist, clear of the panel', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await mockCatalog(page, AUDIO);
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		const plain = await box(page, article);
		await page.goto(lessonUrl);
		await ready(page);
		await expect(panel(page)).toBeVisible();
		await settle(page);
		const reader = await box(page, article);
		const side = (await panel(page).boundingBox())!;
		const viewportCenter = await page.evaluate(() => document.documentElement.clientWidth / 2);
		expect(Math.abs(center(reader) - viewportCenter)).toBeLessThanOrEqual(3);
		expect(Math.abs(reader.width - plain.width)).toBeLessThanOrEqual(1);
		expect(reader.x + reader.width).toBeLessThanOrEqual(side.x);
		expect(side.x + side.width).toBeGreaterThan(1400); // fixed at the right edge
		const bar = await box(page, '[data-testid="lesson-bar"]');
		expect(bar.x + bar.width).toBeLessThanOrEqual(side.x);
	});

	for (const width of [1100, 1120, 1280, 1440]) {
		test(`${width}px: the panel header is clear of the top buttons, and everything in the lesson stays left of the panel`, async ({ page }) => {
			await page.setViewportSize({ width, height: 800 });
			await open(page);
			const side = (await panel(page).boundingBox())!;
			const head = (await page.getByTestId('playlist-title').boundingBox())!;
			const meta = (await page.getByTestId('playlist-count').boundingBox())!;
			const buttons = page.locator('.account .btn, .account a, .account button');
			const count = await buttons.count();
			expect(count).toBeGreaterThan(0);
			for (let i = 0; i < count; i++) {
				const b = await buttons.nth(i).boundingBox();
				if (!b) continue;
				for (const h of [head, meta]) {
					const apart = b.x + b.width <= h.x || h.x + h.width <= b.x || b.y + b.height <= h.y || h.y + h.height <= b.y;
					expect(apart, `button ${i} overlaps the panel header`).toBe(true);
				}
				expect(b.x + b.width).toBeLessThanOrEqual(side.x + 1);
			}
			for (const sel of ['article.lesson', '[data-testid="finish"]', '[data-testid="lesson-bar"]', '[data-testid="vocab-banner"]', '.lesson [data-media]']) {
				const loc = page.locator(sel).first();
				if ((await loc.count()) === 0 || !(await loc.isVisible())) continue;
				const b = (await loc.boundingBox())!;
				expect(b.x + b.width, `${sel} runs under the panel`).toBeLessThanOrEqual(side.x + 1);
				expect(b.x, sel).toBeGreaterThanOrEqual(0);
			}
			await page.locator('[data-testid="finish"]').scrollIntoViewIfNeeded();
			const fin = (await page.locator('[data-testid="finish"]').boundingBox())!;
			expect(fin.x + fin.width).toBeLessThanOrEqual(side.x + 1);
		});
	}

	test('a width that cannot hold both: the reader shrinks equally on both sides and never touches the panel', async ({ page }) => {
		await page.setViewportSize({ width: 1120, height: 800 });
		await open(page);
		const reader = await box(page, article);
		const side = (await panel(page).boundingBox())!;
		const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
		expect(reader.x).toBeGreaterThanOrEqual(side.width); // as much room on the left as the panel takes on the right
		expect(Math.abs(reader.x - (clientWidth - (reader.x + reader.width)))).toBeLessThanOrEqual(2);
		expect(reader.x + reader.width).toBeLessThanOrEqual(side.x);
		expect(reader.width).toBeGreaterThan(480);
	});

	test('below 1100px there is no list after the lesson, and nothing scrolls sideways at 360px', async ({ page }) => {
		for (const width of [1099, 800, 360]) {
			await page.setViewportSize({ width, height: 800 });
			await mockCatalog(page, AUDIO);
			await page.goto(lessonUrl);
			await ready(page);
			await expect(page.getByTestId('playlist-toggle')).toBeVisible();
			await page.waitForTimeout(200);
			await expect(panel(page)).toHaveCount(0);
			expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
		}
	});

	test('right to left: the panel is on the left and the reader stays centered clear of it', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('flutter.languageCode', '"ar"'));
		await page.setViewportSize({ width: 1440, height: 900 });
		await open(page);
		await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
		const reader = await box(page, article);
		const side = (await panel(page).boundingBox())!;
		const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
		expect(side.x).toBeLessThanOrEqual(1);
		expect(reader.x).toBeGreaterThanOrEqual(side.x + side.width);
		expect(Math.abs(center(reader) - clientWidth / 2)).toBeLessThanOrEqual(3);
	});

	test('fullscreen has its own layout: no panel', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await mockCatalog(page, EPISODES);
		await page.goto('/lesson/fs_video');
		await ready(page);
		await expect(panel(page)).toBeVisible();
		await page.getByTestId('fullscreen-toggle').click();
		await expect(panel(page)).toHaveCount(0);
		await expect(page.locator('html')).not.toHaveAttribute('data-reader-list', '');
	});

	for (const scheme of ['light', 'dark'] as const) {
		for (const width of [1440, 360]) {
			test(`${scheme} ${width}px: the panel is a labelled landmark, the current item is marked, no axe violations`, async ({ page }) => {
				await page.emulateMedia({ colorScheme: scheme });
				await page.setViewportSize({ width, height: 800 });
				if (width < 1100) {
					await mockCatalog(page, AUDIO);
					await page.goto(lessonUrl);
					await ready(page);
					await page.getByTestId('playlist-toggle').click();
					await expect(panel(page)).toBeVisible();
					await settle(page);
					await expect(page.getByRole('dialog', { name: 'Podcasts and audio' })).toBeVisible();
				} else {
					await open(page);
					await expect(page.getByRole('complementary', { name: 'Podcasts and audio' })).toBeVisible();
				}
				await expect(page.locator('[aria-current="page"]')).toHaveCount(1);
				// keyboard: the rows are links in the tab order
				const row = page.getByTestId('series-episode').nth(1);
				await row.focus();
				await expect(row).toBeFocused();
				const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
				expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
			});
		}
	}

	test('a long list opens with the current item scrolled into view inside the panel', async ({ page }) => {
		const many = Array.from({ length: 40 }, (_, i) => card(`pod_${i + 1}`, { title: `Podcast ${i + 1}` }));
		many[29] = card('fx_audio_en', { title: 'Audio Lesson' });
		await page.setViewportSize({ width: 1440, height: 700 });
		await mockCatalog(page, many);
		await page.goto('/lesson/fx_audio_en?list=audio&listlang=en');
		await ready(page);
		await expect(page.getByTestId('playlist-position')).toHaveText('30 / 40');
		const current = page.locator('[aria-current="page"]');
		await expect(current).toBeInViewport();
		await expect(page.getByTestId('series-episode').first()).not.toBeInViewport();
	});
});

test.describe('the Playlist button', () => {
	const toggle = (page: Page) => page.getByTestId('playlist-toggle');
	const listUrl = '/lesson/fx_audio_en?list=audio&listlang=en';

	test('appears for a series video and for ?list=, not for a lone lesson, at any width', async ({ page }) => {
		for (const width of [390, 800, 1440]) {
			await page.setViewportSize({ width, height: 800 });
			await mockCatalog(page, EPISODES);
			await page.goto('/lesson/fs_video');
			await ready(page);
			await expect(toggle(page)).toBeVisible();
			await expect(toggle(page)).toHaveAccessibleName('Playlist');
			await mockCatalog(page, AUDIO);
			await page.goto(listUrl);
			await ready(page);
			await expect(toggle(page)).toBeVisible();
			await page.goto('/lesson/fx_audio_en');
			await ready(page);
			await page.waitForTimeout(300);
			await expect(toggle(page)).toHaveCount(0);
		}
	});

	test('390px: it opens the sheet, a row navigates and closes it, focus returns to the button', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 800 });
		await mockCatalog(page, AUDIO);
		await page.goto(listUrl);
		await ready(page);
		await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
		await toggle(page).click();
		const sheet = page.getByTestId('playlist-sheet');
		await expect(sheet).toBeVisible();
		await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
		await expect(sheet.getByRole('heading', { name: 'Podcasts and audio' })).toBeVisible();
		await expect(page.getByTestId('playlist-count')).toHaveText('2 Lessons');
		await expect(page.getByTestId('playlist-position')).toHaveText('1 / 2');
		await expect(page.getByTestId('playlist-next')).toContainText('Second Audio');
		await expect(page.getByTestId('series-episode').first()).toHaveAttribute('aria-current', 'page');
		await page.evaluate(() => ((window as any).__noReload = 'same-document'));
		await page.getByTestId('series-episode').nth(1).click();
		await expect(page).toHaveURL(/\/lesson\/fx_audio_2\?list=audio&listlang=en$/);
		await expect(sheet).toHaveCount(0);
		expect(await page.evaluate(() => (window as any).__noReload)).toBe('same-document');
		await expect(toggle(page)).toBeFocused();
		await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
		// Escape closes it too, with focus on the button
		await toggle(page).click();
		await expect(sheet).toBeVisible();
		await expect(page.getByTestId('playlist-position')).toHaveText('2 / 2');
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(toggle(page)).toBeFocused();
	});

	test('1440px: it collapses and expands the panel, the reader stays centered, the choice is remembered', async ({ page }) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await mockCatalog(page, AUDIO);
		await page.goto(listUrl);
		await ready(page);
		await expect(panel(page)).toBeVisible();
		await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
		const viewportCenter = await page.evaluate(() => document.documentElement.clientWidth / 2);
		await toggle(page).click();
		await expect(panel(page)).toBeVisible();
		await expect(page.getByTestId('series-episode').first()).toBeHidden();
		await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
		await settle(page);
		expect(Math.abs(center(await box(page, 'article.lesson')) - viewportCenter)).toBeLessThanOrEqual(3);
		await page.reload();
		await ready(page);
		await expect(toggle(page)).toBeVisible();
		await expect(page.getByTestId('playlist-collapse')).toHaveAccessibleName('Expand playlist');
		await expect(page.getByTestId('series-episode').first()).toBeHidden();
		await toggle(page).click();
		await expect(page.getByTestId('series-episode').first()).toBeVisible();
		await expect(page.getByTestId('playlist-collapse')).toHaveAccessibleName('Collapse playlist');
		await settle(page);
		expect(Math.abs(center(await box(page, 'article.lesson')) - viewportCenter)).toBeLessThanOrEqual(3);
		const b = await box(page, '[data-testid="playlist-toggle"]');
		expect(b.x + b.width).toBeLessThanOrEqual((await panel(page).boundingBox())!.x + 1);
	});

	test('right to left: the sheet opens and a row closes it', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('flutter.languageCode', '"ar"'));
		await page.setViewportSize({ width: 360, height: 800 });
		await mockCatalog(page, AUDIO);
		await page.goto(listUrl);
		await ready(page);
		await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
		await toggle(page).click();
		await expect(page.getByTestId('playlist-sheet')).toBeVisible();
		await settle(page);
		expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
		await page.getByTestId('series-episode').nth(1).click();
		await expect(page.getByTestId('playlist-sheet')).toHaveCount(0);
		await expect(toggle(page)).toBeFocused();
	});
});

test.describe('collapsing the playlist panel', () => {
	const lessonUrl = '/lesson/fx_audio_en?list=audio&listlang=en';
	const chevron = (page: Page) => page.getByTestId('playlist-collapse');
	const rows = (page: Page) => page.getByTestId('series-episode').first();
	async function open(page: Page, width = 1440) {
		await page.setViewportSize({ width, height: 900 });
		await mockCatalog(page, AUDIO);
		await page.goto(lessonUrl);
		await ready(page);
		await expect(panel(page)).toBeVisible();
		await settle(page);
	}

	test('the chevron collapses to the header and a Next line, expands again, and keeps focus', async ({ page }) => {
		await open(page);
		await expect(chevron(page)).toHaveAccessibleName('Collapse playlist');
		await expect(chevron(page)).toHaveAttribute('aria-controls', 'playlist-body');
		await expect(rows(page)).toBeVisible();
		await expect(page.getByTestId('playlist-next')).toBeVisible();
		await expect(page.getByTestId('playlist-next-line')).toHaveCount(0);
		const full = (await panel(page).boundingBox())!;
		await chevron(page).focus();
		await page.keyboard.press('Enter');
		await expect(rows(page)).toBeHidden();
		await expect(page.getByTestId('playlist-next')).toBeHidden();
		await expect(chevron(page)).toBeFocused();
		await expect(chevron(page)).toHaveAccessibleName('Expand playlist');
		await expect(page.getByTestId('playlist-title')).toHaveText('Podcasts and audio');
		await expect(page.getByTestId('playlist-count')).toHaveText('2 Lessons');
		await expect(page.getByTestId('playlist-position')).toHaveText('1 / 2');
		await expect(page.getByTestId('playlist-next-line')).toHaveText('Next: Second Audio');
		await settle(page);
		const small = (await panel(page).boundingBox())!;
		expect(small.height).toBeLessThan(full.height / 2);
		expect(small.y).toBeLessThanOrEqual(1);
		expect(small.x).toBe(full.x);
		await page.keyboard.press('Space');
		await expect(rows(page)).toBeVisible();
		await expect(chevron(page)).toBeFocused();
		await expect(page.getByTestId('playlist-next-line')).toHaveCount(0);
		await settle(page);
		expect((await panel(page).boundingBox())!.height).toBeCloseTo(full.height, 0);
	});

	test('the header card expands it too; the last lesson has no Next line; the state survives a reload', async ({ page }) => {
		await open(page);
		await chevron(page).click();
		await expect(rows(page)).toBeHidden();
		await page.reload();
		await ready(page);
		await expect(rows(page)).toBeHidden();
		await page.getByTestId('playlist-title').click();
		await expect(rows(page)).toBeVisible();
		await page.reload();
		await ready(page);
		await expect(rows(page)).toBeVisible();
		await page.goto('/lesson/fx_audio_2?list=audio&listlang=en');
		await ready(page);
		await chevron(page).click();
		await expect(page.getByTestId('playlist-position')).toHaveText('2 / 2');
		await expect(page.getByTestId('playlist-next-line')).toHaveCount(0);
	});

	test('the old hidden value of the former Playlist button opens collapsed', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('fluly.web.readerPlaylist', 'hidden'));
		await open(page);
		await expect(rows(page)).toBeHidden();
		await expect(page.getByTestId('playlist-toggle')).toHaveAttribute('aria-expanded', 'false');
	});

	test('the reader stays centered and clear of the panel in both states, in both directions', async ({ page }) => {
		for (const dir of ['ltr', 'rtl'] as const) {
			await page.addInitScript((d) => localStorage.setItem('flutter.languageCode', d === 'rtl' ? '"ar"' : '"en"'), dir);
			await open(page);
			await expect(page.locator('html')).toHaveAttribute('dir', dir);
			const viewportCenter = await page.evaluate(() => document.documentElement.clientWidth / 2);
			for (const collapse of [false, true]) {
				if (collapse) {
					await chevron(page).click();
					await expect(rows(page)).toBeHidden();
					await settle(page);
				}
				const reader = await box(page, 'article.lesson');
				const side = (await panel(page).boundingBox())!;
				expect(Math.abs(center(reader) - viewportCenter)).toBeLessThanOrEqual(3);
				if (dir === 'ltr') expect(reader.x + reader.width).toBeLessThanOrEqual(side.x);
				else expect(reader.x).toBeGreaterThanOrEqual(side.x + side.width);
			}
			await page.evaluate(() => localStorage.removeItem('fluly.web.readerPlaylist'));
		}
	});

	for (const scheme of ['light', 'dark'] as const) {
		for (const collapse of [false, true]) {
			test(`${scheme} ${collapse ? 'collapsed' : 'expanded'}: no axe violations`, async ({ page }) => {
				await page.emulateMedia({ colorScheme: scheme });
				await open(page);
				if (collapse) {
					await chevron(page).click();
					await expect(rows(page)).toBeHidden();
				}
				await settle(page);
				const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
				expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
			});
		}
	}
});
