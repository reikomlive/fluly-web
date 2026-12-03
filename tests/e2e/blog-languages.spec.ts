import { expect } from '@playwright/test';
import { test } from './helpers';

const slug = 'mastering-pronunciation';

test.describe('the blog in many languages', () => {
	test('a translated article is its own page in that language, linked to every version with hreflang', async ({ page }) => {
		await page.goto(`/fr/blog/${slug}`);
		await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
		await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/fr/blog/${slug}$`));
		await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute('href', new RegExp(`/blog/${slug}$`));
		await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute('href', new RegExp(`/blog/${slug}$`));
		await expect(page.locator('link[rel="alternate"][hreflang="de"]')).toHaveAttribute('href', new RegExp(`/de/blog/${slug}$`));
		// Header, footer and call to action are in French too.
		await expect(page.locator('.site-header')).toContainText('Tarifs');
		await expect(page.locator('.site-header a[href="/community"]')).toHaveText('Groupes');
		await expect(page.locator('.site-footer')).toContainText('Politique de confidentialité');
		await expect(page.locator('.site-header a', { hasText: 'Blog' })).toHaveAttribute('href', '/fr/blog');
	});

	test('the language menu opens and switches to another version of the same article', async ({ page }) => {
		await page.goto(`/blog/${slug}`);
		const menu = page.getByTestId('article-languages');
		await menu.locator('summary').click();
		await menu.getByRole('link', { name: 'Deutsch' }).click();
		await expect(page).toHaveURL(new RegExp(`/de/blog/${slug}$`));
		await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	});

	test('right-to-left languages are laid out right to left', async ({ page }) => {
		await page.goto('/ar/blog');
		await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
		await expect(page.getByTestId('blog-languages')).toBeVisible();
	});

	test('the English pages stay English', async ({ page }) => {
		await page.goto('/blog');
		await expect(page.locator('html')).toHaveAttribute('lang', 'en');
		await expect(page.locator('.site-header')).toContainText('Pricing');
		await expect(page.locator('.site-header a[href="/community"]')).toHaveText('Groups');
	});

	test('an unknown language is not a page', async ({ page }) => {
		const res = await page.goto('/xx/blog');
		expect(res?.status()).toBe(404);
	});
});
