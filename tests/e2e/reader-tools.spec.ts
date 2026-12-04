import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { ready, test } from './helpers';

test.use({ locale: 'en-US' });
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
const axe = async (page: Page) => {
	await settle(page);
	const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
	expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
};

test.describe('reader tools sheet (_openReaderTools)', () => {
	test('the tools button opens the sheet; Escape closes it and focus goes back to the button', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		const open = page.getByTestId('tools-open');
		await open.focus();
		await page.keyboard.press('Enter');
		const sheet = page.getByTestId('reader-tools');
		await expect(sheet).toBeVisible();
		await expect(sheet.getByRole('heading', { name: 'Reader tools' })).toBeVisible();
		await expect(page.getByTestId('tools-speaking')).toHaveAttribute('href', '/speak');
		await expect(page.getByTestId('tools-vocabulary')).toHaveAttribute('href', '/vocabulary');
		await axe(page);
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(open).toBeFocused();
	});

	test('AI practice opens the lesson speaking practice', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('tools-open').click();
		await page.getByTestId('tools-ai').click();
		await expect(page.getByTestId('reader-tools')).toHaveCount(0);
		await expect(page.getByRole('dialog')).toBeVisible();
	});

	test('appearance in the lesson: theme, size, line height and font use the Settings keys and apply at once', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		const open = page.getByTestId('tools-open');
		await open.click();
		await page.getByTestId('tools-appearance').click();
		await expect(page.getByTestId('reader-tools')).toHaveCount(0);
		const sheet = page.getByTestId('reader-appearance');
		await expect(sheet).toBeVisible();
		await axe(page);
		await page.getByTestId('appearance-sepia').click();
		await expect(page.locator('html')).toHaveAttribute('data-reader-theme', 'sepia');
		await expect(page.getByTestId('appearance-sepia')).toHaveAttribute('aria-checked', 'true');
		const size = page.getByTestId('appearance-size');
		await size.focus();
		await page.keyboard.press('End');
		await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--reader-scale'))).toBe('1.6');
		const line = page.getByTestId('appearance-line');
		await line.focus();
		await page.keyboard.press('End');
		await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--reader-line-height'))).toBe('2.4');
		await page.getByTestId('appearance-font').selectOption('Serif');
		await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--reader-font'))).toContain('Georgia');
		// the same keys Settings reads
		expect(await page.evaluate(() => localStorage.getItem('flutter.readerTheme'))).toBe('2');
		expect(await page.evaluate(() => localStorage.getItem('flutter.fontScale'))).toBe('1.6');
		await page.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await expect(open).toBeFocused();
		// and the page keeps them after a reload
		await page.reload();
		await expect(page.locator('html')).toHaveAttribute('data-reader-theme', 'sepia');
	});
});

// Not run in the authoring session (it shares the Playwright port with another agent's run); the same checks were made by script.
test.describe('the lesson page follows the reader theme (as the Flutter reader), other screens keep the app theme', () => {
	const bg = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
	const seed = (page: Page, style: number, reader: number | null) =>
		page.addInitScript(([s, r]) => {
			localStorage.setItem('flutter.appThemeStyle', String(s));
			if (r !== null) localStorage.setItem('flutter.readerTheme', String(r));
		}, [style, reader] as const);

	for (const [reader, name, colour] of [[0, 'light', 'rgb(255, 255, 255)'], [1, 'dark', 'rgb(30, 30, 30)'], [2, 'sepia', 'rgb(244, 236, 216)']] as const) {
		test(`reader theme ${name}: the whole page background is ${colour} in a branded dark app`, async ({ page }) => {
			await seed(page, 3, reader);
			await page.goto('/lesson/fx_story_en');
			await ready(page);
			expect(await bg(page)).toBe(colour);
		});
	}
	test('no stored reader theme: a dark app gives the dark reader, a light app the light one', async ({ page }) => {
		await seed(page, 3, null);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		expect(await bg(page)).toBe('rgb(30, 30, 30)');
		await page.goto('/home');
		expect(await bg(page)).toBe('rgb(30, 27, 75)');
	});
	for (const style of [0, 1, 2, 3]) {
		test(`app theme ${style}: the site header and the tab row are one colour`, async ({ page }) => {
			await seed(page, style, null);
			await page.goto('/home');
			const header = page.locator('header.site-header');
			const tabs = page.locator('nav.learn-nav');
			await expect(header).toBeVisible();
			await expect(tabs).toBeVisible();
			const colour = (l: typeof header) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
			expect(await colour(header)).toBe(await colour(tabs));
		});
	}
});
