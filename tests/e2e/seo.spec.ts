import { expect } from '@playwright/test';
import { test } from './helpers';

const jsonLdTypes = (page: import('@playwright/test').Page) =>
	page.locator('script[type="application/ld+json"]').evaluateAll((els) =>
		els.flatMap((e) => {
			const o = JSON.parse(e.textContent ?? '{}');
			return (o['@graph'] ?? [o]).map((x: { '@type': string }) => x['@type']);
		})
	);

test.describe('search and AI discovery', () => {
	test('/lessons lists every language; a language page links to its lessons; a lesson links back', async ({ page }) => {
		await page.goto('/lessons');
		await expect(page).toHaveTitle(/Free Language Lessons in \d+ Languages \| Fluly/);
		expect(await jsonLdTypes(page)).toEqual(expect.arrayContaining(['CollectionPage', 'BreadcrumbList']));
		const first = page.getByTestId('lesson-languages').getByRole('link').first();
		const href = (await first.getAttribute('href'))!;
		await first.click();
		await expect(page).toHaveURL(new RegExp(`${href}$`));
		await expect(page.locator('h1')).toContainText(/^Free .+ lessons$/);
		const lesson = page.locator('main ul a[href^="/lesson/"]').first();
		await expect(lesson).toBeVisible();
		await lesson.click();
		await expect(page.locator('#lesson-text')).toBeVisible();
		await expect(page).toHaveTitle(/: .+ lesson.* \| Fluly$/);
		expect(await jsonLdTypes(page)).toEqual(expect.arrayContaining(['LearningResource', 'BreadcrumbList']));
		await expect(page.getByTestId('lesson-directory')).toHaveAttribute('href', /^\/lessons/);
	});

	test('an unknown language directory is a 404', async ({ page }) => {
		const res = await page.goto('/lessons/klingon');
		expect(res?.status()).toBe(404);
	});

	test('language guides show real lessons and link to all of them', async ({ page }) => {
		await page.goto('/language/english');
		const box = page.getByTestId('guide-lessons');
		await expect(box.getByTestId('article-lesson').first()).toHaveAttribute('href', /^\/lesson\//);
		await expect(box.getByTestId('guide-all-lessons')).toHaveAttribute('href', /^\/lessons/);
	});

	test('the home page names the organisation and site; every marketing page has a preview image', async ({ page }) => {
		await page.goto('/');
		expect(await jsonLdTypes(page)).toEqual(expect.arrayContaining(['Organization', 'WebSite', 'SoftwareApplication']));
		await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/images\/fluly_home_lessons\.webp$/);
		await page.goto('/pricing');
		await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
	});

	test('a WhatsApp group page has one clean title and a breadcrumb', async ({ page }) => {
		await page.goto('/community/learn-french');
		await expect(page).toHaveTitle('Learn French on WhatsApp | Active French Learning Community | Fluly');
		expect(await jsonLdTypes(page)).toContain('BreadcrumbList');
	});

	test('app screens are noindex (links still followed); public pages are not', async ({ request }) => {
		for (const path of ['/settings', '/inbox', '/home']) {
			const html = await (await request.get(path)).text();
			expect(html, path).toContain('<meta name="robots" content="noindex, follow" />');
		}
		for (const path of ['/', '/lessons', '/blog', '/_shell']) {
			const html = await (await request.get(path)).text();
			expect(html, path).not.toContain('noindex, follow');
		}
	});

	test('llms.txt and robots.txt point AI assistants at the right pages', async ({ request }) => {
		const llms = await request.get('/llms.txt');
		expect(llms.status()).toBe(200);
		const text = await llms.text();
		expect(text).toMatch(/^# Fluly\n\n> /);
		expect(text).toContain('https://fluly.io/lessons');
		expect(text).toContain('https://fluly.io/pricing');
		const robots = await (await request.get('/robots.txt')).text();
		expect(robots).toContain('User-agent: OAI-SearchBot');
		expect(robots).toContain('Sitemap: https://fluly.io/sitemap-index.xml');
	});

	test('the sitemap lists the lesson directory', async ({ request }) => {
		const xml = await (await request.get('/sitemap-0.xml')).text();
		expect(xml).toContain('https://fluly.io/lessons</loc>');
		expect(xml).toMatch(/https:\/\/fluly\.io\/lessons\/[a-z-]+<\/loc>/);
	});
});

test.describe('language guide links', () => {
	test('a guide links to the other pages of its language and the same guide in every other language; axe stays clean in light and dark', async ({ page }) => {
		const AxeBuilder = (await import('@axe-core/playwright')).default;
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
			await page.goto('/language/italian/common-mistakes');
			const links = page.getByTestId('guide-links');
			await expect(links.getByRole('link', { name: 'Italian immersion guide' })).toHaveAttribute('href', '/language/italian/immersion-guide');
			await expect(links.getByRole('link', { name: 'Italian hub' })).toHaveAttribute('href', '/language/italian');
			await expect(links.getByRole('link', { name: 'Italian resources' })).toBeVisible();
			await expect(links.getByRole('link', { name: 'Italian: common mistakes' })).toHaveCount(0);
			await expect(links.getByRole('link', { name: 'Swahili: common mistakes' })).toHaveAttribute('href', '/language/swahili/common-mistakes');
			await expect(links.getByRole('link')).toHaveCount(15);
			const r = await new AxeBuilder({ page }).include('[data-testid="guide-links"]').analyze();
			expect(r.violations.map((v) => v.id)).toEqual([]);
		}
		await page.goto('/language/swahili');
		await expect(page.getByTestId('guide-links').getByRole('link', { name: 'Italian hub' })).toHaveAttribute('href', '/language/italian');
	});
});
