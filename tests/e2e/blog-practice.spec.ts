import { expect } from '@playwright/test';
import { test } from './helpers';

test.describe('blog articles link to real lessons and live rooms', () => {
	test('the header jumps to the practice section; its cards open lessons, the live room card opens /speak', async ({ page }) => {
		await page.goto('/blog/why-you-learn-faster-by-listnening');
		await page.getByTestId('article-jump').click();
		const section = page.getByTestId('article-practice');
		await expect(section).toBeInViewport();
		const cards = section.getByTestId('article-lesson');
		expect(await cards.count()).toBeGreaterThan(0);
		await expect(cards.first()).toHaveAttribute('href', /^\/lesson\/[^/]+$/);
		await expect(page.getByTestId('article-live')).toHaveAttribute('href', '/speak');
		await expect(page.getByTestId('article-browse')).toHaveAttribute('href', '/home/browse');
		const href = await cards.first().getAttribute('href');
		await cards.first().click();
		await expect(page).toHaveURL(new RegExp(`${href}$`));
		await expect(page.locator('#lesson-text')).toBeVisible();
	});

	test('the spaced-repetition article offers the flashcard review instead of browsing', async ({ page }) => {
		await page.goto('/blog/importance-of-spaced-repetition');
		await expect(page.getByTestId('article-review')).toHaveAttribute('href', '/vocabulary');
		await expect(page.getByTestId('article-browse')).toHaveCount(0);
	});

	test('every article has the section', async ({ page }) => {
		await page.goto('/blog');
		const links = await page.locator('a[href^="/blog/"]').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute('href')!))]);
		expect(links.length).toBeGreaterThan(5);
		for (const href of links) {
			await page.goto(href);
			await expect(page.getByTestId('article-practice'), href).toBeVisible();
		}
	});
});
