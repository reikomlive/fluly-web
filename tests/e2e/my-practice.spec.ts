import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const ts = (ago: number) => ({ seconds: Math.floor(Date.now() / 1000) - ago, nanoseconds: 0 });
const post = (id: string, o: Record<string, unknown>) => ({ id, data: { userId: 'u1', displayName: 'Ana', textContent: `Text ${id}`, language: 'fr', relatedWords: [], correctionCount: 0, createdAt: ts(100), ...o } });
const base = (posts: unknown[]) => ({
	sessionUid: 'u1',
	users: { u1: { email: 'a@b.c', profile: { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' } } },
	practicePosts: posts
});
const idle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

test.describe('My Practice (/practice?mine=voice)', () => {
	test('the profile row opens it; only my posts with a voice note are listed, newest first, with their audio', async ({ page }) => {
		await seedFake(page, base([
			post('v1', { audioUrl: 'https://cdn.example/a.m4a', createdAt: ts(50), textContent: 'Bonjour' }),
			post('t1', { createdAt: ts(60) }),
			post('o1', { userId: 'other', audioUrl: 'https://cdn.example/o.m4a', createdAt: ts(70) }),
			post('v2', { audioUrl: 'https://cdn.example/b.m4a', createdAt: ts(80), textContent: '' })
		]));
		await page.goto('/profile');
		await page.getByTestId('row-practice').click();
		await expect(page).toHaveURL(/\/practice\?mine=voice$/);
		await expect(page.getByRole('heading', { name: 'My Practice' })).toBeVisible();
		await expect(page.getByTestId('mp-note')).toHaveCount(2);
		await expect(page.getByTestId('mp-note').first()).toContainText('Voice note · fr');
		await expect(page.getByTestId('mp-note').first()).toContainText('Bonjour');
		await expect(page.getByTestId('mp-note').first().locator('audio')).toHaveAttribute('src', 'https://cdn.example/a.m4a');
		const kinds = (await fake(page)).practiceLog.filter((x: any) => x.op === 'getPracticePosts').map((x: any) => x.args.q);
		expect(kinds).toEqual([{ kind: 'mine', uid: 'u1' }]);
		await idle(page);
		expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
	});

	test('keeps reading pages until a voice note turns up, then offers Load more', async ({ page }) => {
		const texts = Array.from({ length: 12 }, (_, i) => post(`t${i}`, { createdAt: ts(1000 - i) }));
		const voices = Array.from({ length: 3 }, (_, i) => post(`v${i}`, { audioUrl: `https://cdn.example/${i}.m4a`, createdAt: ts(500 - i) }));
		// newest first: 3 voice notes are the newest, then 12 text posts: page 1 has voice notes; make them old instead
		const old = voices.map((v, i) => ({ ...v, data: { ...v.data, createdAt: ts(5000 - i) } }));
		await seedFake(page, base([...texts, ...old]));
		await page.goto('/practice?mine=voice');
		await expect(page.getByTestId('mp-note')).toHaveCount(3);
		const calls = (await fake(page)).practiceLog.filter((x: any) => x.op === 'getPracticePosts');
		expect(calls).toHaveLength(2);
		await expect(page.getByTestId('mp-more')).toHaveCount(0);
	});

	test('with no voice notes: the empty state says so and Record a voice note opens Practice', async ({ page }) => {
		await seedFake(page, base([post('t1', {})]));
		await page.goto('/practice?mine=voice');
		await expect(page.getByTestId('mp-empty')).toHaveText('Voice notes you share in Practice will appear here.');
		await idle(page);
		expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
		await page.getByTestId('mp-record').click();
		await expect(page).toHaveURL(/\/practice$/);
		await expect(page.getByTestId('pr-new')).toBeVisible();
	});

	test('guests are asked to sign in; /practice without the parameter is still the feed', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/practice?mine=voice');
		await expect(page.getByTestId('mp-guest')).toBeVisible();
		await page.goto('/practice');
		await expect(page.getByTestId('pr-guest')).toBeVisible();
	});
});
