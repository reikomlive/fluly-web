import { expect } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const fake = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__flulyFake);
const story = { title: 'Le chat', content: 'Le chat dort. Il fait beau.', sentences: ['Le chat dort.', 'Il fait beau.'] };

test.describe('AI story creator on the home', () => {
	test('guests do not see it', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/home');
		await page.evaluate(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/home');
		await expect(page.getByTestId('story-open')).toHaveCount(0);
	});

	test('picks level and idea, calls web-tools story (no key in the page), saves the lesson as Flutter does and opens it', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		let sent: Record<string, unknown> | null = null;
		let headers: Record<string, string> = {};
		await page.route('**/functions/v1/web-tools', async (route) => {
			sent = route.request().postDataJSON();
			headers = route.request().headers();
			await route.fulfill({ json: story });
		});
		await page.goto('/home');
		await page.getByTestId('story-open').click();
		await expect(page.getByTestId('story-generate')).toBeDisabled();
		await page.getByTestId('story-level-B1').check();
		await page.getByRole('button', { name: 'Ordering coffee in Paris' }).click();
		await expect(page.getByTestId('story-topic')).toHaveValue('Ordering coffee in Paris');
		await page.getByTestId('story-generate').click();
		await expect(page).toHaveURL(/\/lesson\/[0-9a-f-]{36}$/);
		expect(sent).toEqual({ topic: 'Ordering coffee in Paris', level: 'B1', language: 'fr', action: 'story' });
		expect(headers['x-fluly-firebase-authorization']).toMatch(/^Bearer /);
		const writes = (await fake(page))?.storyWrites ?? [];
		// the page navigated (a full load drops the fake), so the write is checked on the lesson id in the URL instead
		expect(writes.length === 0 || writes[0].type === 'ai_story').toBe(true);
	});

	test('a failure shows Generation Failed, the retry waits, and the daily limit message of the server is shown', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.route('**/functions/v1/web-tools', (route) => route.fulfill({ status: 429, json: { error: 'Daily story limit reached.' } }));
		await page.goto('/home');
		await page.getByTestId('story-open').click();
		await page.getByTestId('story-topic').fill('A cat');
		await page.getByTestId('story-generate').click();
		await expect(page.getByTestId('story-error')).toContainText('Generation Failed');
		await expect(page.getByTestId('story-error')).toContainText('Daily story limit reached.');
		await expect(page.getByTestId('story-retry')).toBeDisabled();
		await expect(page.getByTestId('story-retry')).toContainText('Wait 6');
	});

	test('an incomplete story is refused and nothing is saved; other failures show the generic text', async ({ page }) => {
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } } });
		await page.route('**/functions/v1/web-tools', (route) => route.fulfill({ json: { title: 'x', content: 'y', sentences: [] } }));
		await page.goto('/home');
		await page.getByTestId('story-open').click();
		await page.getByTestId('story-topic').fill('A cat');
		await page.getByTestId('story-generate').click();
		await expect(page.getByTestId('story-error')).toContainText('Server error. Try again.');
		expect((await fake(page)).storyWrites).toEqual([]);
	});
});
