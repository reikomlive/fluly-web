import { expect, type Page } from '@playwright/test';
import { test } from './helpers';
import { seedFake } from './helpers';

// The admin tabs ported in the second admin round: Learning, Analytics, Retention, CMS and Import/Publish (fake backend).
test.use({ locale: 'en-US' });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const ts = (agoMs: number) => ({ seconds: Math.floor((Date.now() - agoMs) / 1000), nanoseconds: 0 });
const ADMIN = 'reikomuk@gmail.com';
const profile = (email: string) => ({ isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email });
const seed = (email: string, adminDocs: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email, profile: profile(email) } }, adminDocs, ...extra });
const localKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const utcKey = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

test.describe('/admin tabs', () => {
	test('a non-admin never sees the tabs and nothing is read or written', async ({ page }) => {
		await seedFake(page, seed('ana@example.com', { 'lessons/l1': { title: 'X' } }));
		await page.goto('/admin');
		await expect(page).not.toHaveURL(/\/admin/);
		await expect(page.locator('[data-testid^="ad-tab-"]')).toHaveCount(0);
		expect((await fake(page)).adminLog).toEqual([]);
	});

	test('Analytics without a published report: "backend not deployed" and the released client-side overview', async ({ page }) => {
		await seedFake(page, seed(ADMIN, { 'users/a': { isPremium: true, createdAt: ts(3600_000), lastActiveAt: ts(60_000) }, 'users/b': { createdAt: ts(40 * 86_400_000) }, 'promo_codes/C1': { isClaimed: true, amount_paid: 1250 } }));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-analytics').click();
		await expect(page.getByTestId('an-not-deployed')).toContainText('Analytics backend not deployed');
		await expect(page.getByTestId('lg-total')).toHaveText('2');
		await expect(page.getByTestId('lg-premium')).toHaveText('1');
		await expect(page.getByTestId('lg-active')).toHaveText('1');
		await expect(page.getByTestId('lg-revenue')).toHaveText('$12.50');
	});

	test('Retention without a published report: the released calculator from activeDays', async ({ page }) => {
		const today = localKey(new Date());
		await seedFake(page, seed(ADMIN, { 'users/a': { createdAt: ts(86_400_000 * 2) }, [`users/a/activeDays/${today}`]: { date: today }, 'users/p': { isPremium: true, premiumType: 'promo' }, [`users/p/activeDays/${today}`]: { date: today } }));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-retention').click();
		await expect(page.getByTestId('an-not-deployed')).toBeVisible();
		await expect(page.getByTestId('lg-dau')).toHaveText('2');
		await expect(page.getByTestId('lg-retention')).toContainText('1 free · 1 paid');
		await expect(page.getByTestId('lg-retention')).toContainText('promo: 1');
	});

	test('Analytics with a published report renders the dashboard from analyticsDashboard', async ({ page }) => {
		const days: Record<string, unknown> = {};
		for (let i = 1; i <= 30; i++) days[utcKey(i)] = { daily: { dau: 10 + i, wau: 40, mau: 90, registered: 2, lessonStarted: 5, lessonCompleted: 3, learners: 4, learningTime: 1200 }, cohorts: { account_d1: [10, 5, 3] } };
		const header = { generation: 'g1', asOf: Date.now(), coverageStart: utcKey(60), firstDate: utcKey(60), lastDate: utcKey(0), closedThrough: utcKey(1), totalProfiles: 321, segments: ['all'] };
		const docs: Record<string, unknown> = { 'analyticsDashboard/current': header };
		const week = (k: string) => Math.floor(Date.parse(`${k}T00:00:00Z`) / 86_400_000 / 7);
		for (const [k, v] of Object.entries(days)) {
			const id = `analyticsDashboard/g1/windows/all~${week(k)}`;
			docs[id] = { days: { ...((docs[id] as { days?: object })?.days ?? {}), [k]: v } };
		}
		await seedFake(page, seed(ADMIN, docs));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-analytics').click();
		await expect(page.getByTestId('an-dashboard')).toBeVisible();
		await expect(page.getByTestId('an-metric').filter({ hasText: /^Total users/ })).toContainText('321');
		await expect(page.getByTestId('an-metric').filter({ hasText: /^Daily active users/ })).toContainText('11');
		await page.getByTestId('an-sec-retention').click();
		await expect(page.getByTestId('an-heatmap')).toContainText('50.0%');
	});

	test('Analytics refused by the rules shows the administrator message', async ({ page }) => {
		await seedFake(page, seed(ADMIN, {}, { adminDeniedPaths: ['analyticsDashboard'] }));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-analytics').click();
		await expect(page.getByTestId('an-denied')).toBeVisible();
	});

	test('Learning: validates, refuses an unknown learner, then saves the Flutter document', async ({ page }) => {
		await seedFake(page, seed(ADMIN, { 'users/learner1': { displayName: 'L' } }));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-learning').click();
		await page.getByTestId('lr-user').fill('nobody');
		await page.getByTestId('lr-title').fill('Try this');
		await page.getByTestId('lr-message').fill('It fits your level.');
		await page.getByTestId('lr-dest').fill('https://evil.example');
		await page.getByTestId('lr-save').click();
		await expect(page.getByTestId('lr-err-dest')).toHaveText('Enter an in-app destination.');
		await page.getByTestId('lr-dest').fill('/lesson/abc');
		await page.getByTestId('lr-save').click();
		await expect(page.getByTestId('lr-result')).toHaveText('No user was found with that ID.');
		await page.getByTestId('lr-user').fill('learner1');
		await page.getByTestId('lr-save').click();
		await expect(page.getByTestId('lr-result')).toHaveText('Saved to this learner’s System Notifications.');
		await expect(page.getByTestId('lr-history')).toContainText('Try this');
		const w = (await fake(page)).adminLog.filter((x: any) => x.op === 'adminWrite');
		expect(w).toEqual([{ op: 'adminWrite', args: [{ op: 'add', path: 'users/learner1/notifications', data: { type: 'tip', title: 'Try this', message: 'It fits your level.', timestamp: { $serverTimestamp: true }, isRead: false, actionUrl: '/lesson/abc', data: { source: 'admin', learningOpportunity: true } } }] }]);
	});

	test('CMS: list, search, add a YouTube lesson, edit and delete', async ({ page }) => {
		await seedFake(page, seed(ADMIN, { 'lessons/old1': { title: 'Candide', title_lower: 'candide', language: 'fr', difficulty: 'advanced', content: 'Il était.', createdAt: ts(10_000) }, 'lessons/old2': { title: 'Other', title_lower: 'other', createdAt: ts(20_000) } }));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-cms').click();
		await expect(page.getByTestId('cms-row')).toHaveCount(2);
		await page.getByTestId('cms-search').fill('cand');
		await expect(page.getByTestId('cms-row')).toHaveCount(1);
		await page.getByTestId('cms-search').fill('');
		await page.getByTestId('cms-add').click();
		await page.getByTestId('cms-f-title').fill('New one');
		await page.getByTestId('cms-f-video').fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
		await page.getByTestId('cms-f-lang').selectOption('es');
		await page.getByTestId('cms-f-content').fill('Hola. Adiós.');
		await page.getByTestId('cms-f-transcript').fill('1\n00:00:01,000 --> 00:00:02,000\nHola\n');
		await page.getByTestId('cms-srt').click();
		await expect(page.getByTestId('cms-f-transcript')).toHaveValue(/"text": "Hola"/);
		await page.getByTestId('cms-save').click();
		await expect(page.getByTestId('cms-note')).toHaveText('Saved yt_dQw4w9WgXcQ.');
		const added = (await fake(page)).adminLog.filter((x: any) => x.op === 'adminWrite').at(-1).args[0];
		expect(added).toMatchObject({ op: 'set', path: 'lessons/yt_dQw4w9WgXcQ', data: { title: 'New one', language: 'es', sentences: ['Hola.', 'Adiós.'], transcript: [{ start: 1, end: 2, text: 'Hola' }], userId: 'admin' } });
		await page.getByTestId('cms-row').filter({ hasText: 'Candide' }).getByTestId('cms-edit').click();
		await expect(page.getByTestId('cms-f-title')).toHaveValue('Candide');
		await page.getByTestId('cms-f-title').fill('Candide 2');
		await page.getByTestId('cms-save').click();
		await expect(page.getByTestId('cms-row').filter({ hasText: 'Candide 2' })).toHaveCount(1);
		expect((await fake(page)).adminLog.filter((x: any) => x.op === 'adminWrite').at(-1).args[0]).toMatchObject({ op: 'update', path: 'lessons/old1' });
		await page.getByTestId('cms-row').filter({ hasText: 'Other' }).getByTestId('cms-delete').click();
		await page.getByTestId('cms-confirm-delete').click();
		await expect(page.getByTestId('cms-row').filter({ hasText: 'Other' })).toHaveCount(0);
		expect((await fake(page)).adminLog.filter((x: any) => x.op === 'adminWrite').at(-1).args).toEqual([{ op: 'delete', path: 'lessons/old2' }]);
	});

	test('Import/Publish: invalid lessons get a reason, a valid one publishes, an existing one asks first', async ({ page }) => {
		await seedFake(page, seed(ADMIN, { 'lessons/yt_9bZkp7q19f0': { title: 'Already there' } }));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-import').click();
		const lessons = [
			{ title: 'Local video', language: 'fr', type: 'video', videoUrl: '/data/user/0/video.mp4' },
			{ title: 'Article', language: 'fr', type: 'text', content: 'Bonjour.', sentences: ['Bonjour.'] },
			{ title: 'Clip', language: 'es', type: 'video', videoUrl: 'https://youtu.be/9bZkp7q19f0' }
		];
		await page.getByTestId('imp-text').fill(JSON.stringify(lessons));
		await page.getByTestId('imp-read').click();
		await expect(page.getByTestId('imp-row')).toHaveCount(3);
		await expect(page.getByTestId('imp-invalid')).toHaveCount(1);
		await page.getByTestId('imp-row').nth(1).getByTestId('imp-publish').click();
		await expect(page.getByTestId('imp-row').nth(1).getByTestId('imp-done')).toContainText('published to app');
		await page.getByTestId('imp-row').nth(2).getByTestId('imp-publish').click();
		await expect(page.getByTestId('imp-confirm')).toBeVisible();
		await page.getByTestId('imp-confirm-yes').click();
		await expect(page.getByTestId('imp-row').nth(2).getByTestId('imp-done')).toContainText('yt_9bZkp7q19f0');
		const writes = (await fake(page)).adminLog.filter((x: any) => x.op === 'adminWrite').map((x: any) => x.args[0]);
		expect(writes.map((w: any) => [w.op, w.path])).toEqual([['add', 'lessons'], ['set', 'lessons/yt_9bZkp7q19f0']]);
	});

	test('a refused write is reported, not shown as saved', async ({ page }) => {
		await seedFake(page, seed(ADMIN, { 'users/learner1': {} }, { adminWritesFail: true }));
		await page.goto('/admin');
		await page.getByTestId('ad-tab-learning').click();
		await page.getByTestId('lr-user').fill('learner1');
		await page.getByTestId('lr-title').fill('T');
		await page.getByTestId('lr-message').fill('M');
		await page.getByTestId('lr-dest').fill('/progress');
		await page.getByTestId('lr-save').click();
		await expect(page.getByTestId('lr-result')).toHaveText('Could not save: an administrator account is required.');
	});

	test('axe on each new tab', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		const today = localKey(new Date());
		await seedFake(page, seed(ADMIN, { 'users/a': { createdAt: ts(86_400_000) }, [`users/a/activeDays/${today}`]: { date: today }, 'lessons/l1': { title: 'Candide', createdAt: ts(1000) } }));
		await page.goto('/admin');
		for (const [tab, ready] of [['learning', 'lr-form'], ['analytics', 'lg-overview'], ['retention', 'lg-retention'], ['cms', 'cms-row'], ['import', 'imp-text']]) {
			await page.getByTestId(`ad-tab-${tab}`).click();
			await expect(page.getByTestId(ready).first()).toBeVisible();
			const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(r.violations.map((v) => `${tab}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});
});
