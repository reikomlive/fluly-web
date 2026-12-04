import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

const card = (id: string, o: Record<string, unknown> = {}) => ({
	id, title: `Lesson ${id}`, language: 'fr', type: 'text', owner: 'user_x', imageUrl: null, difficulty: 'A1', genre: 'general',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2020-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none', ...o
});
// Plain and News tie for a beginner (level +3); Adv is far above. Math.random is 0 in these tests, so the best of the top three wins.
const CARDS = [card('plain'), card('news1', { genre: 'News' }), card('adv', { difficulty: 'C1' })];
async function mock(page: Page, cards = CARDS, all = cards) {
	await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: cards.length, pageSize: 50, sections: { other: { count: cards.length, pages: 1 } } } }));
	await page.route('**/catalog/cards/fr/pool.json', (r) => r.fulfill({ json: cards }));
	await page.route('**/catalog/cards/fr/all.json', (r) => r.fulfill({ json: all }));
	await page.route('**/catalog/cards/fr/other/head.json', (r) => r.fulfill({ json: cards }));
}
// Active today (no daily reminder banner) and already asked about push (no "Stay on track" dialog): neither covers the button.
const doc = (extra: Record<string, unknown> = {}) => ({ currentLanguage: 'fr', nativeLanguage: 'en', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c', doc: { lastLoginDate: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 }, ...extra } });
const seed = (extra: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({ sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile: doc(extra) } }, ...more });
const HOUR = 3_600_000;
const word = (w: string, o: Record<string, unknown> = {}) => ({ word: w, baseForm: w, language: 'fr', translation: `t-${w}`, status: 1, timesEncountered: 1, reviewCount: 1, stability: 2, difficulty: 5, lastReviewed: new Date(Date.now() - 72 * HOUR).toISOString(), createdAt: new Date(Date.now() - 300 * HOUR).toISOString(), dueAt: new Date(Date.now() - 5 * HOUR).toISOString(), userId: 'u1', ...o });
const words = (n: number, o: Record<string, unknown> = {}) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`w${i}`, word(`mot${String.fromCharCode(97 + (i % 26))}${i}`, o)]));

async function open(page: Page, s: unknown = seed(), cards = CARDS, all = cards) {
	await page.addInitScript(() => {
		Math.random = () => 0;
		localStorage.setItem('flutter.push_opt_in_asked_u1', 'true');
	});
	await seedFake(page, s);
	// a thin local signal asks the AI (ai-tools.spec.ts): here there is no key, so the local result stands
	await page.route('**/functions/v1/web-tools', (r) => r.fulfill({ json: { configured: false }, headers: { 'access-control-allow-origin': '*' } }));
	await mock(page, cards, all);
	await page.goto('/home');
	await expect(page.getByTestId('finder-fab')).toBeVisible();
}
const sheet = (page: Page) => page.getByTestId('finder-sheet');
const noRecognizer = (page: Page) =>
	page.addInitScript(() => {
		delete (window as any).SpeechRecognition;
		delete (window as any).webkitSpeechRecognition;
	});
async function openSheet(page: Page) {
	await page.getByTestId('finder-fab').click();
	await expect(sheet(page)).toBeVisible();
}
async function closeSheet(page: Page) {
	await page.keyboard.press('Escape');
	await expect(sheet(page)).toHaveCount(0); // the timers are set once it has closed
}
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
const axe = async (page: Page) => {
	await settle(page);
	const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
	expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
};
const box = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;
const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

test.describe('Smart Lesson Finder', () => {
	test('the button is on Home; the sheet has its input phase and the result phase; Start lesson opens the lesson', async ({ page }) => {
		await open(page);
		await expect(page.getByTestId('finder-fab')).toHaveAccessibleName('Smart Lesson Finder');
		await openSheet(page);
		await expect(page.getByTestId('finder-input')).toBeVisible();
		await expect(page.getByRole('button', { name: /Challenge me/ })).toBeVisible();
		await expect(page.getByRole('button', { name: /Easy mode today/ })).toBeVisible();
		// Deep Analysis is offered to a signed-in person (its AI step is covered in ai-tools.spec.ts)
		await expect(page.getByTestId('finder-deep')).toBeVisible();
		await axe(page);
		await page.getByTestId('finder-find').click();
		await expect(page.getByTestId('finder-result')).toBeVisible();
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson plain');
		await expect(page.getByTestId('finder-result')).toContainText('Matches your current Beginner level');
		await axe(page);
		await page.getByTestId('finder-again').click();
		await expect(page.getByTestId('finder-input')).toBeVisible();
		await page.getByTestId('finder-find').click();
		await page.getByTestId('finder-start').click();
		await page.waitForURL(/\/lesson\/plain/);
	});

	test('the finder searches every lesson of the language, not only the pool', async ({ page }) => {
		await open(page, seed(), [card('adv', { difficulty: 'C1' })], CARDS);
		await openSheet(page);
		await page.getByTestId('finder-find').click();
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson plain');
	});

	test('a mood chip and a typed description change the result, and typing clears the chip', async ({ page }) => {
		await open(page);
		await openSheet(page);
		await page.getByRole('button', { name: /Real-world topic/ }).click();
		await expect(page.getByRole('button', { name: /Real-world topic/ })).toHaveAttribute('aria-pressed', 'true');
		await page.getByTestId('finder-find').click();
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson news1');
		await expect(page.getByTestId('finder-result')).toContainText('Fits your mood: Real-world topic');
		await page.getByTestId('finder-again').click();
		await page.getByTestId('finder-text').fill('a quiet evening');
		await expect(page.getByRole('button', { name: /Real-world topic/ })).toHaveAttribute('aria-pressed', 'false');
		await page.getByTestId('finder-find').click();
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson plain');
		await page.getByTestId('finder-again').click();
		await page.getByTestId('finder-text').fill('some news please');
		await page.getByTestId('finder-find').click();
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson news1');
	});

	test('a lesson in the recent history is penalised by 5, a profile topic adds 4', async ({ page }) => {
		await open(page, seed({}, { recentLessons: { u1: ['plain', 'news1'] } }));
		await openSheet(page);
		await page.getByTestId('finder-find').click();
		// plain 3-5 and news1 3-5 both fall below adv (0)
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson adv');
	});

	test('the profile topics count', async ({ page }) => {
		const s = seed({}, {});
		(s.users.u1.profile as Record<string, unknown>).topics = ['news'];
		await open(page, s, [card('plain'), card('adv', { difficulty: 'C1', genre: 'World news' })]);
		await openSheet(page);
		await page.getByTestId('finder-find').click();
		await expect(page.getByTestId('finder-title')).toHaveText('Lesson adv');
		await expect(page.getByTestId('finder-result')).toContainText('Aligns with your interest in World news');
	});

	test('a guest can use the finder', async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await open(page, { sessionUid: null, users: {} });
		await openSheet(page);
		await page.getByTestId('finder-find').click();
		await expect(page.getByTestId('finder-result')).toBeVisible();
	});

	test('Escape closes the sheet and focus returns to the button', async ({ page }) => {
		await open(page);
		await openSheet(page);
		await page.keyboard.press('Escape');
		await expect(sheet(page)).toHaveCount(0);
		await expect(page.getByTestId('finder-fab')).toBeFocused();
	});

	test('the button moves with the arrow keys, Home resets it, and the sheet offers a reset too', async ({ page }) => {
		await open(page);
		const fab = page.getByTestId('finder-fab');
		const start = await box(page, 'finder-fab');
		await fab.focus();
		await page.keyboard.press('ArrowLeft');
		await page.keyboard.press('ArrowLeft');
		const moved = await box(page, 'finder-fab');
		expect(moved.x).toBeLessThan(start.x - 20);
		await page.keyboard.press('Home');
		expect((await box(page, 'finder-fab')).x).toBeCloseTo(start.x, 0);
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('Enter');
		await expect(sheet(page)).toBeVisible();
		await page.getByTestId('finder-reset').click();
		await expect(sheet(page)).toHaveCount(0);
		expect((await box(page, 'finder-fab')).y).toBeCloseTo(start.y, 0);
		await expect(fab).toBeFocused();
	});

	test('dragging moves it to a side edge and it never settles on the Import pill', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 740 });
		await open(page);
		const fab = page.getByTestId('finder-fab');
		const b = await box(page, 'finder-fab');
		await page.mouse.move(b.x + 28, b.y + 28);
		await page.mouse.down();
		await page.mouse.move(150, 300, { steps: 5 });
		await page.mouse.move(340, 720, { steps: 5 }); // into the bottom right corner, onto the Import pill
		await page.mouse.up();
		await expect(sheet(page)).toHaveCount(0); // a drag is not a tap
		const f = await box(page, 'finder-fab');
		expect(overlaps(f, await box(page, 'import-fab'))).toBe(false);
		expect(f.x + f.width).toBeGreaterThan(300); // the right edge
		await fab.click();
		await expect(sheet(page)).toBeVisible();
	});
});

test.describe('placement of the button', () => {
	for (const [name, w, h] of [['phone 360', 360, 740], ['desktop', 1280, 800]] as const) {
		test(`${name}: clear of the Import pill, and of the now-playing bar when it shows`, async ({ page }) => {
			await page.setViewportSize({ width: w, height: h });
			await open(page);
			await expect(page.getByTestId('import-fab')).toBeVisible();
			expect(overlaps(await box(page, 'finder-fab'), await box(page, 'import-fab'))).toBe(false);
			const f = await box(page, 'finder-fab');
			expect(f.x + f.width).toBeLessThanOrEqual(w);
			await page.evaluate(() => {
				const bar = document.createElement('div');
				bar.dataset.testid = 'now-playing';
				bar.setAttribute('style', 'position:fixed;inset-inline:0;inset-block-end:0;block-size:4.5rem;z-index:25;background:#ddd');
				document.body.append(bar);
			});
			const bar = await box(page, 'now-playing');
			expect(overlaps(await box(page, 'finder-fab'), bar)).toBe(false);
			expect(overlaps(await box(page, 'finder-fab'), await box(page, 'import-fab'))).toBe(false);
		});
	}
});

test.describe('tips (Flutter timing: 40 s after the sheet closes, 12 minutes after a dismissal)', () => {
	// a nudge on screen holds the tips back (they never stack), so the tips are tested without a recognizer
	test.beforeEach(({ page }) => noRecognizer(page));
	test('the first tip appears 40 seconds after closing the sheet, in a polite live region, and rotates', async ({ page }) => {
		await page.clock.install();
		await open(page, seed({ streakDays: 5, xp: 120 }, { vocab: { u1: words(3) } }));
		await expect(page.getByTestId('finder-live')).toHaveCount(0); // nothing is loaded before the first tap
		await openSheet(page);
		await expect(page.getByTestId('finder-live')).toHaveAttribute('aria-live', 'polite');
		await page.keyboard.press('Escape');
		await page.clock.fastForward(39_000);
		await expect(page.getByTestId('finder-tip')).toHaveCount(0);
		await page.clock.fastForward(2_000);
		const tip = page.getByTestId('finder-tip');
		await expect(tip).toBeVisible();
		await expect(tip).toHaveAttribute('data-kind', 'find');
		await expect(tip).toContainText('Find Your Perfect Lesson');
		await expect(tip.getByTestId('finder-tip-secondary')).toHaveText('Take Test');
		await settle(page);
		await axe(page);
		// the rotation position is kept in the app's preference key
		expect(await page.evaluate(() => localStorage.getItem('flutter.fab_tip_idx_home_0'))).toBe('1');
		// "Find for me" opens the sheet
		await tip.getByTestId('finder-tip-primary').click();
		await expect(sheet(page)).toBeVisible();
		await expect(page.getByTestId('finder-tip')).toHaveCount(0);
		await closeSheet(page);
		// dismissed by hand: the context stays quiet for 12 minutes
		await page.clock.fastForward(11 * 60_000);
		await expect(page.getByTestId('finder-tip')).toHaveCount(0);
		await page.clock.fastForward(61_000);
		await expect(page.getByTestId('finder-tip')).toHaveAttribute('data-kind', 'streak');
		await expect(page.getByTestId('finder-tip')).toContainText('5-Day Streak!');
		await page.getByTestId('finder-tip-x').click();
		await expect(page.getByTestId('finder-tip')).toHaveCount(0);
	});

	test('more than 8 words due: the review reminder, which opens the Review screen', async ({ page }) => {
		await page.clock.install();
		await open(page, seed({}, { vocab: { u1: words(9) } }));
		await openSheet(page);
		await closeSheet(page);
		await page.clock.fastForward(41_000);
		await expect(page.getByTestId('finder-tip')).toContainText('9 Words Ready to Review');
		await page.getByTestId('finder-tip-primary').click();
		await page.waitForURL(/\/vocabulary/);
	});

	test('the XP tip, and no tip for guests', async ({ page }) => {
		await page.clock.install();
		await open(page, seed({ xp: 40 }));
		await page.evaluate(() => localStorage.setItem('flutter.fab_tip_idx_home_0', '1'));
		await openSheet(page);
		await closeSheet(page);
		await page.clock.fastForward(41_000);
		await expect(page.getByTestId('finder-tip')).toContainText('You Have 40 XP');
	});

	test('guests get no tips', async ({ page }) => {
		await page.clock.install();
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await open(page, { sessionUid: null, users: {} });
		await openSheet(page);
		await closeSheet(page);
		await page.clock.fastForward(5 * 60_000);
		await expect(page.getByTestId('finder-tip')).toHaveCount(0);
	});

	test('the tip bubble is clear of the Import pill', async ({ page }) => {
		await page.setViewportSize({ width: 360, height: 740 });
		await page.clock.install();
		await open(page, seed({ xp: 40 }));
		await openSheet(page);
		await closeSheet(page);
		await page.clock.fastForward(41_000);
		await expect(page.getByTestId('finder-tip')).toBeVisible();
		await settle(page);
		expect(overlaps(await box(page, 'finder-tip'), await box(page, 'import-fab'))).toBe(false);
		expect(overlaps(await box(page, 'finder-tip'), await box(page, 'finder-fab'))).toBe(false);
	});
});

test.describe('speaking nudge', () => {
	test('after 3 idle minutes a saved word is offered; saying it earns 8 XP and counts the pronunciation', async ({ page }) => {
		await page.addInitScript(() => {
			(window as any).SpeechRecognition = class {
				lang = '';
				continuous = false;
				interimResults = false;
				onresult: any = null;
				onend: any = null;
				onerror: any = null;
				start() {
					setTimeout(() => this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: (window as any).__heard ?? '' } }] }), 50);
				}
				stop() {}
			};
		});
		await page.clock.install();
		await open(page, seed({ pronunciationsCompleted: 4, todayPronunciationsCompleted: 1, lastPronunciationDate: { seconds: 1, nanoseconds: 0 } }, { vocab: { u1: { a: word('bonjour') } } }));
		await openSheet(page);
		await closeSheet(page);
		await page.clock.fastForward(41_000); // the tip comes first
		await expect(page.getByTestId('finder-tip')).toBeVisible();
		await page.getByTestId('finder-tip-x').click();
		await page.clock.fastForward(3 * 60_000);
		const nudge = page.getByTestId('finder-nudge');
		await expect(nudge).toBeVisible();
		await expect(page.getByTestId('finder-nudge-word')).toHaveText('bonjour');
		await settle(page);
		await axe(page);
		await page.evaluate(() => ((window as any).__heard = 'bonjour'));
		await page.getByTestId('finder-nudge-say').click();
		await expect(page.getByTestId('finder-nudge-stop')).toBeVisible(); // listening: the recognizer has started
		await page.clock.fastForward(200);
		await expect(page.getByTestId('finder-nudge-score')).toContainText('100%');
		await expect(page.getByTestId('finder-nudge-score')).toContainText('Nailed it! +8 XP');
		await expect.poll(() => page.evaluate(() => (window as any).__flulyFake.xp.u1)).toBe(8);
		const w = await page.evaluate(() => (window as any).__flulyFake.pronunciationCounterWrites);
		expect(w).toHaveLength(1);
		expect(w[0]).toMatchObject({ uid: 'u1', pronunciationsCompleted: 5, todayPronunciationsCompleted: 1 });
		await page.getByTestId('finder-nudge-x').click();
		await expect(nudge).toHaveCount(0);
	});

	test('a wrong word earns nothing', async ({ page }) => {
		await page.addInitScript(() => {
			(window as any).SpeechRecognition = class {
				lang = '';
				continuous = false;
				interimResults = false;
				onresult: any = null;
				onend: any = null;
				onerror: any = null;
				start() {
					setTimeout(() => this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'zzzzz' } }] }), 50);
				}
				stop() {}
			};
		});
		await page.clock.install();
		await open(page, seed({}, { vocab: { u1: { a: word('bonjour') } } }));
		await openSheet(page);
		await closeSheet(page);
		await page.clock.fastForward(41_000);
		await page.getByTestId('finder-tip-x').click();
		await page.clock.fastForward(3 * 60_000);
		await page.getByTestId('finder-nudge-say').click();
		await expect(page.getByTestId('finder-nudge-stop')).toBeVisible(); // listening: the recognizer has started
		await page.clock.fastForward(200);
		await expect(page.getByTestId('finder-nudge-score')).toContainText('0%');
		expect(await page.evaluate(() => (window as any).__flulyFake.xp.u1 ?? 0)).toBe(0);
	});

	test('no nudge without a speech recognizer', async ({ page }) => {
		await noRecognizer(page);
		await page.clock.install();
		await open(page, seed({}, { vocab: { u1: { a: word('bonjour') } } }));
		await openSheet(page);
		await closeSheet(page);
		await page.clock.fastForward(41_000);
		await page.getByTestId('finder-tip-x').click();
		await page.clock.fastForward(4 * 60_000);
		await expect(page.getByTestId('finder-nudge')).toHaveCount(0);
	});
});
