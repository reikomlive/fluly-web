import { expect, type Page } from '@playwright/test';
import { mockWallet, test } from './helpers';
import { seedFake } from './helpers';

test.use({ locale: 'en-US' });
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'ana@example.com' };
const word = (w: string, translation: string) => ({ word: w, baseForm: w, language: 'fr', translation, status: 2, timesEncountered: 2, reviewCount: 2, stability: 2, difficulty: 5, lastReviewed: '2026-01-01T00:00:00.000Z', createdAt: '2025-12-01T00:00:00.000Z', dueAt: '2026-01-01T00:00:00.000Z', userId: 'u1' });
const VOCAB = { merci: word('merci', 'thank you'), chat: word('chat', 'cat'), chien: word('chien', 'dog') };
const seed = (extra: Record<string, unknown> = {}, p: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: { ...profile, ...p } } }, vocab: { u1: VOCAB }, ...extra });
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const today = (page: Page) => page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
const ls = (page: Page, k: string) => page.evaluate((key) => localStorage.getItem('flutter.' + key), k);
/** A string preference is stored JSON encoded (shared_preferences_web), so its text is JSON inside JSON. */
const lsStr = async (page: Page, k: string) => JSON.parse((await ls(page, k)) ?? 'null') as string | null;
const lsList = async (page: Page, k: string) => JSON.parse((await ls(page, k)) ?? '[]') as string[];

async function finishSession(page: Page) {
	await page.goto('/vocabulary');
	await expect(page.getByTestId('review-card')).toBeVisible(); // the session starts by itself when cards are due
	for (let i = 0; i < 3; i++) {
		const w = (await page.getByTestId('review-word').innerText()).trim();
		await page.getByRole('button', { name: new RegExp(`^${(VOCAB as Record<string, { translation: string }>)[w].translation}$`) }).click();
		await expect(page.getByTestId('feedback')).toHaveText('Correct!');
		await page.waitForTimeout(1100);
	}
	await expect(page.getByTestId('session-complete')).toBeVisible();
}

test.describe('streak', () => {
	test('finishing a flashcard review records the day: streakState, streakDays, streakEvents and the user document', async ({ page }) => {
		await seedFake(page, seed());
		await finishSession(page);
		const date = await today(page);
		await expect.poll(async () => (await fake(page)).streak.u1?.state?.current).toBe(1);
		const s = (await fake(page)).streak.u1;
		expect(Object.keys(s.days)).toEqual([date]);
		expect(s.days[date]).toMatchObject({ localDate: date, status: 'practiced' });
		expect(Object.keys(s.events)).toEqual([`extended_${date}_1`]);
		expect(s.events[`extended_${date}_1`]).toMatchObject({ eventType: 'streak_extended', localDate: date, value: 1 });
		expect(s.state).toMatchObject({ version: 2, current: 1, longest: 1, lastActiveDate: date });
		expect(s.state.summary.status).toBe('safeToday');
		// the legacy fields on users/{uid}, which older apps and the reminder job read
		const user = (await page.evaluate(() => (window as any).__flulyFake)).streak.u1;
		expect(user.transactions).toBe(1);
		// the shared local cache and the (now empty) pending queue, under Flutter's keys
		await expect.poll(async () => await lsList(page, 'streak_pending_v2_u1')).toEqual([]);
		expect(JSON.parse((await lsStr(page, 'streak_state_v2_u1'))!)).toMatchObject({ current: 1, lastActiveDate: date });
		expect(await ls(page, 'streak_days')).toBe('1');
		expect(await lsStr(page, 'streak_last_login')).toBe(date);
		// recorded as a vocabulary review in the analytics journal
		await page.evaluate(() => (window as any).__flulyAnalytics.flush());
		await expect.poll(async () => JSON.stringify((await fake(page)).analytics)).toContain('vocabularyReviewed');
	});

	test('a failed sync keeps the activity in the pending queue and the next summary sends it', async ({ page }) => {
		await seedFake(page, seed({ streakFail: true }));
		await finishSession(page);
		await expect.poll(async () => (await lsList(page, 'streak_pending_v2_u1')).length).toBe(1);
		expect(JSON.parse((await lsList(page, 'streak_pending_v2_u1'))[0])).toMatchObject({ activity: 'flashcardReview', completedLesson: false });
		expect(JSON.parse((await lsStr(page, 'streak_state_v2_u1'))!).current).toBe(1); // the local state already counts it
		// the network is back: a fresh page (and fake backend) whose localStorage still holds the queue
		await seedFake(page, seed({ streakFail: false }));
		await page.goto('/progress');
		await expect(page.getByTestId('pg-streak-current')).toHaveText('1');
		expect((await fake(page)).streak.u1.state.current).toBe(1);
		expect(await lsList(page, 'streak_pending_v2_u1')).toEqual([]);
	});

	test('/progress shows the milestone, the streak summary, totals and per-language counts', async ({ page }) => {
		const date = '2026-11-28';
		const dayKey = (off: number) => new Date(Date.parse(`${date}T12:00:00Z`) + off * 86400000).toISOString().slice(0, 10);
		void dayKey;
		await seedFake(
			page,
			seed({}, { doc: { xp: 321, totalListeningMinutes: 45, streakDays: 0 } })
		);
		await page.goto('/progress');
		await expect(page.getByTestId('pg-level')).toBeVisible();
		await expect(page.getByTestId('pg-known')).toHaveText('3');
		await expect(page.getByTestId('pg-streak-status')).toHaveAttribute('data-status', 'none');
		await expect(page.getByTestId('pg-day')).toHaveCount(7);
		await expect(page.getByTestId('pg-xp')).toHaveText('321');
		await expect(page.getByTestId('pg-langs')).toContainText('French');
	});

	test('guests are asked to log in', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/progress');
		await expect(page.getByTestId('pg-guest')).toBeVisible();
	});

	test('accessibility: axe finds no WCAG A/AA violations on /progress', async ({ page }) => {
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		await seedFake(page, seed());
		await page.goto('/progress');
		await expect(page.getByTestId('pg-streak')).toBeVisible();
		const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
		expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
	});
});

test.describe('streak repair and rest days', () => {
	const key = (off: number) => {
		const d = new Date();
		d.setDate(d.getDate() + off);
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	};
	/** A broken streak that can still be restored: last active two days ago, the first missed day was yesterday, the window closes tomorrow. */
	const brokenState = () => ({ current: 0, longest: 5, lastActiveDate: key(-2), freezeInventory: 0, graceLastUsedDate: null, previousStreak: 5, firstMissedDate: key(-1), repairDeadlineUtc: new Date(Date.now() + 24 * 3600e3).toISOString(), repaired: false, timeZoneId: 'local', lastTimeZoneChangeDate: null, records: {}, restDayDates: [], claimedMilestones: [], version: 2 });
	const withBroken = (state: Record<string, unknown>, coins: number, extra: Record<string, unknown> = {}) => seed({ streakDocs: { u1: state } }, { doc: { wallet: { coins, currency: 'USD' }, streakDays: 0, ...extra } });
	const repairCalls = (w: Awaited<ReturnType<typeof mockWallet>>) => w.calls.filter((c) => c.action === 'streak_repair');

	// The coin debit and the repair are decided by the Supabase `wallet` function (PUBLIC_WALLET_FUNCTION is on in the e2e build). It is mocked
	// here with the same planRepair the server runs; the client never writes users/{uid}.wallet or the repair records itself.
	test('with enough coins the restore dialog shows the balance, the wallet function spends 50 coins and the run is restored', async ({ page }) => {
		const broken = brokenState();
		await seedFake(page, withBroken(broken, 120));
		const wallet = await mockWallet(page, { coins: 120, state: broken });
		await page.goto('/progress');
		await expect(page.getByTestId('pg-streak-status')).toHaveAttribute('data-status', 'brokenRepairable');
		await expect(page.getByTestId('pg-previous')).toHaveText('Previous streak: 5 days');
		await page.getByTestId('pg-repair').click();
		await expect(page.getByTestId('pg-repair-dialog')).toContainText('Use 50 coins to restore your previous 5-day run. You have 120.');
		await page.getByTestId('pg-repair-yes').click();
		await expect(page.getByTestId('pg-streak-current')).toHaveText('6');
		await expect(page.getByTestId('pg-repair')).toHaveCount(0);
		expect(repairCalls(wallet)).toHaveLength(1);
		expect(repairCalls(wallet)[0].body).toMatchObject({ action: 'streak_repair', requestId: expect.any(String), timeZoneId: expect.any(String) });
		expect(repairCalls(wallet)[0].authorization).toBe('Bearer fake-id-token-u1'); // the Firebase ID token, nothing else
		expect(wallet.coins()).toBe(70);
		expect(JSON.parse((await lsStr(page, 'streak_state_v2_u1'))!)).toMatchObject({ current: 6, repaired: true, previousStreak: 0 });
		const s = (await fake(page)).streak.u1;
		expect(s.repairs ?? {}).toEqual({}); // written by the server, not by the browser
		expect(s.userWrites?.wallet).toBeUndefined();
	});

	test('with too few coins nothing is spent and the app says so', async ({ page }) => {
		const broken = brokenState();
		await seedFake(page, withBroken(broken, 49));
		const wallet = await mockWallet(page, { coins: 49, state: broken });
		await page.goto('/progress');
		await page.getByTestId('pg-repair').click();
		await page.getByTestId('pg-repair-yes').click();
		await expect(page.getByTestId('pg-streak-message')).toHaveText('The repair window ended or you need more coins.');
		expect(repairCalls(wallet)).toHaveLength(1); // a refusal is final: no retry
		expect(wallet.coins()).toBe(49);
		const f = await fake(page);
		expect(f.streak.u1.repairs ?? {}).toEqual({});
		expect(f.streak.u1.state).toMatchObject({ current: 0, previousStreak: 5, repaired: false });
		expect(f.streak.u1.userWrites).toBeUndefined();
	});

	test('Premium sees the free wording and pays nothing', async ({ page }) => {
		const broken = brokenState();
		await seedFake(page, seed({ streakDocs: { u1: broken } }, { isPremium: true, doc: { isPremium: true, wallet: { coins: 0 }, streakDays: 0 } }));
		const wallet = await mockWallet(page, { coins: 0, isPremium: true, state: broken });
		await page.goto('/progress');
		await page.getByTestId('pg-repair').click();
		await expect(page.getByTestId('pg-repair-dialog')).toContainText('Included with Premium. Restore your previous 5-day run.');
		await page.getByTestId('pg-repair-yes').click();
		await expect(page.getByTestId('pg-streak-current')).toHaveText('6');
		expect(repairCalls(wallet)).toHaveLength(1);
		expect(wallet.coins()).toBe(0);
	});

	test('rest days: two in a week are planned, the third is refused, and the message says so', async ({ page }) => {
		await seedFake(page, seed());
		await page.goto('/progress');
		const wed = async (extra: number) =>
			page.evaluate((x) => {
				const d = new Date();
				d.setDate(d.getDate() + (8 - (d.getDay() || 7)) + 2 + x); // the Wednesday of next week, plus x days
				return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
			}, extra);
		const plan = async (date: string) => {
			await page.getByTestId('pg-rest').click();
			await page.getByTestId('pg-rest-date').fill(date);
			await page.getByTestId('pg-rest-save').click();
		};
		const d1 = await wed(0);
		await plan(d1);
		await expect(page.getByTestId('pg-streak-message')).toHaveText('Rest day planned. It will protect your streak without adding a day.');
		await plan(await wed(1));
		await expect(page.getByTestId('pg-streak-message')).toHaveText('Rest day planned. It will protect your streak without adding a day.');
		await plan(await wed(2));
		await expect(page.getByTestId('pg-streak-message')).toHaveText('You can plan up to two rest days per week.');
		const s = (await fake(page)).streak.u1;
		expect(s.state.restDayDates).toEqual([d1, await wed(1)]);
		expect(s.days[d1].status).toBe('rest');
	});
});
