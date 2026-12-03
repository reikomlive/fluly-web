import { readFileSync, readdirSync } from 'node:fs';
import { expect } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const word = (w: string, status: number) => ({ word: w, translation: '', language: 'fr', status, lastReviewed: { seconds: 1, nanoseconds: 0 }, createdAt: { seconds: 1, nanoseconds: 0 } });

// A French home-row lesson and its build-time word list (static/catalog/cards/fr/words/<id>.json).
const sections = readdirSync('static/catalog/cards/fr').filter((s) => !s.includes('.') && s !== 'words');
const head = JSON.parse(readFileSync(`static/catalog/cards/fr/${sections[0]}/head.json`, 'utf8')) as Array<{ id: string }>;
const lesson = head[0];
const ids = (JSON.parse(readFileSync(`static/catalog/cards/fr/words/${encodeURIComponent(lesson.id)}.json`, 'utf8')) as string).split(' ');

test.describe('"% known" on lesson cards', () => {
	test('signed in: each card shows the share of its words the person knows, and the new ones', async ({ page }) => {
		const knownIds = ids.slice(0, 7);
		// status 0 is "new", even when the word is saved
		const vocab = Object.fromEntries([...knownIds.map((w) => [w, word(w, 3)]), [ids[8], word(ids[8], 0)]]);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, vocab: { u1: vocab } });
		await page.goto('/home');
		const card = page.locator('.wrap', { has: page.locator(`a[href="/lesson/${encodeURIComponent(lesson.id)}"]`) }).first();
		await card.scrollIntoViewIfNeeded();
		const percent = Math.floor((knownIds.length / ids.length) * 100);
		await expect(card.getByTestId('card-known')).toContainText(`${percent}% known`);
		await expect(card.getByTestId('card-known')).toContainText(`${ids.length - knownIds.length} New`);
	});

	test('guests see no bar and fetch no word lists', async ({ page }) => {
		const fetched: string[] = [];
		page.on('request', (r) => r.url().includes('/words/') && fetched.push(r.url()));
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/home');
		await expect(page.getByTestId('lesson-card').first()).toBeVisible();
		await page.mouse.wheel(0, 2000);
		await page.waitForTimeout(500);
		await expect(page.getByTestId('card-known')).toHaveCount(0);
		expect(fetched).toEqual([]);
	});
});
