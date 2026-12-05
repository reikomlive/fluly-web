import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { test } from './helpers';
import { TRANSLATION, CARD_TRANSLATION, USER, lsJson, mockTranslation, ready, seedFake, tapWord, todayInBrowser, wordPoint } from './helpers';

// English UI, Spanish as the learner's native language (so English lessons get a translation).
test.use({ locale: 'en-US' });
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('fluly_web.native_language', 'es'));
});

// ---------- server-rendered text, no JavaScript ----------
test.describe('no JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('lesson text, title, lang and dir are in the raw HTML', async ({ page }) => {
		const res = await page.goto('/lesson/fx_story_en');
		expect(res?.status()).toBe(200);
		await expect(page.locator('h1')).toHaveText('The Tall Man');
		await expect(page.locator('p[data-i="0"]')).toHaveText('Hello world.');
		await expect(page.locator('article')).toHaveAttribute('lang', 'en');
		await expect(page.locator('article')).toHaveAttribute('dir', 'ltr');
	});

	test('the words show the hand cursor (they are tappable), not the text caret', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		const p = page.locator('#lesson-text p').first();
		await expect(p).toBeVisible();
		expect(await p.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer');
	});
	test('Arabic lesson renders RTL', async ({ page }) => {
		await page.goto('/lesson/fx_ar');
		await expect(page.locator('article')).toHaveAttribute('dir', 'rtl');
		await expect(page.locator('article')).toHaveAttribute('lang', 'ar');
		await expect(page.locator('p[data-i="0"]')).toHaveText('مرحبا بكم.');
		await expect(page.locator('h1')).toHaveText('درس عربي');
	});

	test('head: title, description, canonical on fluly.io, Open Graph', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		// Bundled lessons carry a descriptive search title: the lesson, its language, kind and level.
		await expect(page).toHaveTitle(/^The Tall Man: English (reading|audio|video) lesson( \([^)]+\))? \| Fluly$/);
		await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Hello world/);
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://fluly.io/lesson/fx_story_en');
		for (const p of ['og:title', 'og:description', 'og:image', 'og:url'])
			await expect(page.locator(`meta[property="${p}"]`)).toHaveCount(1);
	});
});

/** Clicks an in-app link, which SvelteKit's router turns into a client-side transition (as every lesson link and goto() in the app). */
async function clientNavigate(page: import('@playwright/test').Page, href: string): Promise<void> {
	await page.evaluate((h) => {
		const a = document.createElement('a');
		a.href = h;
		a.textContent = 'go';
		document.querySelector('main')!.prepend(a);
		a.click();
	}, href);
}

// ---------- lessons that are not bundled: static shell, read from Firestore in the browser (REST mocked) ----------
test.describe('non-bundled lessons (Firestore, browser-rendered)', () => {
	test('opened directly: the shell (no lesson text in the HTML), then the lesson read from lessons/{id}', async ({ page, request }) => {
		const raw = await request.get('/lesson/fs_lesson');
		expect(raw.status()).toBe(200); // the /lesson/** rewrite to the shell: a static host has no 404 to give before the browser asks Firestore
		const rawHtml = await raw.text();
		expect(rawHtml).not.toContain('Served by Firestore.');
		expect(rawHtml).toContain('<meta name="robots" content="noindex"'); // crawlers that read the raw HTML never index a rewritten URL
		const auth: Array<string | undefined> = [];
		page.on('request', (r) => r.url().includes('/documents/') && auth.push(r.headers()['authorization']));
		await page.goto('/lesson/fs_lesson');
		await expect(page.locator('h1')).toHaveText('Firestore Lesson');
		await expect(page.locator('p[data-i="0"]')).toHaveText('Served by Firestore.');
		await expect(page).toHaveTitle('Firestore Lesson | Fluly');
		await expect(page.locator('meta[name="robots"]')).toHaveCount(0); // a found lesson may be indexed
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://fluly.io/lesson/fs_lesson');
		expect(auth.length).toBeGreaterThan(0);
		expect(auth.filter(Boolean)).toEqual([]); // anonymous reads: the rules decide, as for any visitor
		await ready(page);
		await expect(page.getByTestId('play')).toBeVisible(); // the same reader as a bundled lesson
	});

	test('a private lesson (isPublic false) opened by link renders but is noindex with no canonical; system lessons stay indexable', async ({ page }) => {
		await page.goto('/lesson/fs_private');
		await expect(page.locator('p[data-i="0"]')).toHaveText('Only for people with the link.');
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
		await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
		await page.goto('/lesson/fs_system');
		await expect(page.locator('p[data-i="0"]')).toHaveText('Shipped by Fluly.');
		await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://fluly.io/lesson/fs_system');
	});

	test('generated_lessons with isPublic is shown; without it the text is never shown', async ({ page }) => {
		await page.goto('/lesson/gen_public');
		await expect(page.locator('p[data-i="0"]')).toHaveText('Bonjour le monde.');
		await expect(page.locator('article')).toHaveAttribute('lang', 'fr');
		await page.goto('/lesson/gen_private');
		await expect(page.getByTestId('lesson-missing')).toContainText('This lesson was not found.');
		await expect(page.locator('body')).not.toContainText('Secret text');
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
	});

	test('missing: "This lesson was not found." with noindex, after a loading state that is noindex too', async ({ page }) => {
		let release!: () => void;
		const held = new Promise<void>((r) => (release = r));
		await page.route('**/documents/lessons/does_not_exist?*', async (route) => {
			await held;
			await route.continue();
		});
		await page.goto('/lesson/does_not_exist');
		await expect(page.getByTestId('lesson-loading')).toHaveText('Loading lesson...');
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
		release();
		await expect(page.getByTestId('lesson-missing')).toContainText('This lesson was not found.');
		await expect(page.locator('h1')).toHaveText('Lesson not found');
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
		await expect(page).toHaveTitle('Lesson not found | Fluly');
	});

	test('a Firestore outage is shown as an outage (never as "not found"), noindex, and Try again reloads it', async ({ page }) => {
		await page.goto('/lesson/fs_down');
		await expect(page.getByTestId('lesson-down')).toContainText('Lessons are temporarily unavailable. Please try again.');
		await expect(page.getByTestId('lesson-missing')).toHaveCount(0);
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
		let calls = 0;
		await page.route('**/documents/*/fs_down?*', (r) => {
			calls++;
			return r.fulfill({ status: 404, body: '{}' });
		});
		await page.getByTestId('lesson-retry').click();
		await expect(page.getByTestId('lesson-missing')).toBeVisible();
		expect(calls).toBeGreaterThan(0);
	});

	test('in-app navigation to a non-bundled lesson: no __data.json, no HTML shell fetched as data, audio context kept', async ({ page }) => {
		const asked: string[] = [];
		page.on('request', (r) => asked.push(new URL(r.url()).pathname));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.evaluate(() => ((window as unknown as { __sameDocument: boolean }).__sameDocument = true));
		// a client-side transition, as the story creator's goto() and every in-app lesson link make
		await clientNavigate(page, '/lesson/fs_lesson');
		await expect(page).toHaveURL(/\/lesson\/fs_lesson$/);
		await expect(page.locator('h1')).toHaveText('Firestore Lesson');
		await expect(page.locator('p[data-i="0"]')).toHaveText('Served by Firestore.');
		expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)).toBe(true);
		expect(asked.filter((p) => p.endsWith('__data.json'))).toEqual([]);
		expect(asked).toContain('/catalog/lessons/fs_lesson.json'); // the 404 that says "not bundled"
		// and back to a bundled one: its static JSON, no Firestore read
		const before = asked.length;
		await page.goBack();
		await expect(page.locator('h1')).toHaveText('The Tall Man');
		expect(asked.slice(before).some((p) => p.includes('/documents/'))).toBe(false);
	});

	test('in-app navigation to a missing lesson shows the not-found state in place', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await clientNavigate(page, '/lesson/does_not_exist');
		await expect(page.getByTestId('lesson-missing')).toContainText('This lesson was not found.');
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
	});

	test('bundled lessons are still plain static pages: text in the raw HTML, no Firestore read', async ({ page, request }) => {
		const res = await request.get('/lesson/fx_story_en');
		expect(await res.text()).toContain('Hello world.');
		expect(res.headers()['cache-control']).toContain('s-maxage=600');
		const firestore: string[] = [];
		page.on('request', (r) => r.url().includes('/documents/') && firestore.push(r.url()));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		expect(firestore).toEqual([]);
	});
});

test.describe('URL forms', () => {
	test('trailing slash and .html redirect, /lesson goes home', async ({ request }) => {
		const a = await request.get('/lesson/fx_story_en/', { maxRedirects: 0 });
		expect([301, 308]).toContain(a.status());
		expect(a.headers()['location']).toBe('/lesson/fx_story_en');
		const b = await request.get('/lesson/fx_story_en.html', { maxRedirects: 0 });
		expect(b.status()).toBe(301);
		expect(b.headers()['location']).toBe('/lesson/fx_story_en');
		const c = await request.get('/lesson', { maxRedirects: 0 });
		expect(c.status()).toBe(301);
		expect(c.headers()['location']).toBe('/');
	});
});

// ---------- guest ----------
test.describe('guest', () => {
	test('tap a word: card with translation, in under 100 ms at 4x CPU slowdown', async ({ page, context }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		const cdp = await context.newCDPSession(page);
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
		// warm the lazy chunk once so the measurement is the tap path, as the plan's budget describes
		await tapWord(page, 0, 'Hello');
		await expect(page.getByTestId('word-card')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('word-card')).toHaveCount(0);

		await page.waitForTimeout(500); // let the throttle settle
		// Median of 5 taps: other processes can starve this machine (load average above 50 was observed while
		// single samples took 0.5 to 2.7 s), so one sample is not a latency measurement.
		const samples: number[] = [];
		for (let n = 0; n < 5; n++) {
			const { x, y } = await wordPoint(page, 1, 'nice');
			// Arm the observers and WAIT for that to finish before clicking: input events travel a different path
			// than CDP evaluate calls, so under CPU throttle a click can overtake an un-awaited evaluate.
			await page.evaluate(() => {
				(window as unknown as { __tap: Promise<number> }).__tap = new Promise<number>((resolve) => {
					let start = 0;
					document.addEventListener('pointerup', () => (start = performance.now()), { capture: true, once: true });
					const mo = new MutationObserver(() => {
						const d = document.querySelector('[data-testid="word-card"]');
						if (d && d.hasAttribute('open')) {
							mo.disconnect();
							resolve(performance.now() - start);
						}
					});
					mo.observe(document.body, { childList: true, subtree: true, attributes: true });
					setTimeout(() => resolve(Infinity), 6000);
				});
			});
			await page.mouse.click(x, y);
			const v = await page.evaluate(() => (window as unknown as { __tap: Promise<number> }).__tap);
			samples.push(v);
			await page.keyboard.press('Escape');
			await expect(page.getByTestId('word-card')).toHaveCount(0);
		}
		samples.sort((p, q) => p - q);
		const median = samples[2];
		console.log(`tap to card visible at 4x CPU: median ${median.toFixed(1)} ms (samples ${samples.map((v) => v.toFixed(0)).join(', ')})`);
		expect(median).toBeLessThan(100);
		await tapWord(page, 1, 'nice');
		await expect(page.getByTestId('translation')).toHaveText(CARD_TRANSLATION);
	});

	test('guest tap limit (50/day, shared keys) blocks the 51st lookup', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_story_en');
		const today = await todayInBrowser(page);
		await page.evaluate((d) => {
			localStorage.setItem('flutter.guest_tap_date', JSON.stringify(d));
			localStorage.setItem('flutter.guest_tap_count', '50');
		}, today);
		await page.reload();
		await ready(page);
		await tapWord(page, 0, 'Hello');
		await expect(page.getByTestId('notice')).toHaveAttribute('data-kind', 'guest-lookups');
		await expect(page.getByTestId('word-card')).toHaveCount(0);
	});

	test('guest tap counter increments under the Flutter key and resets on a new day', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_story_en');
		await page.evaluate(() => {
			localStorage.setItem('flutter.guest_tap_date', JSON.stringify('2000-01-01'));
			localStorage.setItem('flutter.guest_tap_count', '50');
		});
		await page.reload();
		await ready(page);
		await tapWord(page, 0, 'Hello');
		await expect(page.getByTestId('word-card')).toBeVisible();
		expect(await lsJson(page, 'guest_tap_count')).toBe(1);
		expect(await lsJson(page, 'guest_tap_date')).toBe(await todayInBrowser(page));
	});

	test('the card shows the lemma as Root and the save stores it as baseForm (lemma file loaded on demand)', async ({ page }) => {
		await mockTranslation(page);
		let lemmaRequests = 0;
		await page.route('**/lemmas/en.txt', (r) => (lemmaRequests++, r.fulfill({ body: 'earth\tworld\tworlds\n', contentType: 'text/plain' })));
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		expect(lemmaRequests).toBe(0); // never at page load
		await tapWord(page, 0, 'world');
		await expect(page.getByTestId('root-form')).toContainText('earth');
		expect(lemmaRequests).toBe(1);
		await page.getByTestId('save-3').click();
		const j = JSON.parse((await lsJson(page, 'guest_learning_journal_v2')) as string);
		expect(JSON.stringify(j)).toContain('"baseForm":"earth"');
	});

	test('saving a word writes the Flutter guest journal shape and shared keys', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await expect(page.getByTestId('translation')).toHaveText(CARD_TRANSLATION);
		await page.getByTestId('save-3').click();
		const raw = (await lsJson(page, 'guest_learning_journal_v2')) as string; // a JSON string inside JSON
		const j = JSON.parse(raw);
		expect(j.schemaVersion).toBe(2);
		expect(Object.keys(j).sort()).toEqual(
			['createdAt', 'events', 'lastActive', 'lastLanguage', 'lessons', 'listeningSeconds', 'schemaVersion', 'words', 'xp'].sort()
		);
		const w = j.words['en:world'];
		expect(w).toMatchObject({ id: 'world', word: 'world', baseForm: 'world', translation: TRANSLATION, language: 'en', status: 3, lessonId: 'fx_story_en' });
		for (const k of ['savedAt', 'lastReviewed', 'createdAt', 'firstTappedAt', 'lastTappedAt', 'tapCount']) expect(w).toHaveProperty(k);
		// openCount is 2 on a first visit: the gate writes guest_viewed_ids first, and with no journal yet
		// Flutter's _readJournal upgrades that legacy key (openCount 1) before recordLessonOpened adds 1.
		expect(j.lessons['fx_story_en']).toMatchObject({ lessonId: 'fx_story_en', openCount: 2, completed: false, type: 'text' });
		expect(j.events.map((e: { type: string }) => e.type)).toEqual(['lesson_opened', 'word_tapped', 'word_saved']);
		// legacy summary keys kept in sync, as Flutter does
		expect(await lsJson(page, 'guest_progress_language')).toBe('en');
		expect(await lsJson(page, 'guest_progress_xp')).toBe(0);
		expect(await lsJson(page, 'guest_viewed_ids')).toEqual(['fx_story_en']);
	});

	test('50 distinct lessons gate: a new lesson after 50 is blocked, a known one is not', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		const ids = Array.from({ length: 50 }, (_, i) => `seen_${i}`);
		await page.evaluate((v) => localStorage.setItem('flutter.guest_viewed_ids', JSON.stringify(v)), ids);
		await page.reload();
		await ready(page);
		await expect(page.getByTestId('notice')).toHaveAttribute('data-kind', 'guest-lessons');
		await page.keyboard.press('Escape'); // blocking dialog: cannot be dismissed
		await expect(page.getByTestId('notice')).toBeVisible();
		expect(await lsJson(page, 'guest_viewed_ids')).toEqual(ids);
		await page.evaluate((v) => localStorage.setItem('flutter.guest_viewed_ids', JSON.stringify([...v, 'fx_story_en'].slice(1))), ids);
		await page.reload();
		await ready(page);
		await expect(page.getByTestId('notice')).toHaveCount(0);
	});

	test('keyboard: arrows move by word, Enter opens the card, Escape closes it and returns focus', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.locator('#lesson-text').focus();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('ArrowRight');
		await expect(page.locator('[role="status"][aria-live="polite"]').first()).toHaveText('world');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('word-card')).toBeVisible();
		await expect(page.locator('#card-title')).toHaveText('world');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('word-card')).toHaveCount(0);
		await expect(page.locator('#lesson-text')).toBeFocused();
	});

	test('accessibility: axe finds no WCAG A/AA violations (light and dark)', async ({ page }) => {
		for (const scheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme: scheme });
			await page.goto('/lesson/fx_story_en');
			await ready(page);
			const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
			expect(results.violations.map((v) => `${scheme}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
		}
	});
});


/** Number of painted-layer word chips of a status (the tint boxes behind the lesson text). */
const chips = (page: import('@playwright/test').Page, status: string) =>
	page.evaluate((st) => document.querySelectorAll(`#lesson-text .wb i[data-s="${st}"]`).length, status);

test.describe('word chips look like the Flutter app', () => {
	test.use({ viewport: { width: 390, height: 844 } });
	for (const theme of ['light', 'dark', 'sepia']) {
		test(`rounded 4px boxes hugging each word, one height, clear space between lines (${theme})`, async ({ page }) => {
			await page.goto('/lesson/fs_long');
			await ready(page);
			await page.evaluate((th) => (document.documentElement.dataset.readerTheme = th), theme);
			await expect.poll(() => chips(page, '0')).toBeGreaterThan(20);
			const m = await page.evaluate(() => {
				const p = document.querySelector('p[data-i="0"]') as HTMLElement;
				const text = p.firstChild as Text;
				const pr = p.getBoundingClientRect();
				const els = [...p.querySelectorAll<HTMLElement>('.wb i')];
				const boxes = els.map((e) => e.getBoundingClientRect());
				// each word's glyph rect, in order
				const words: DOMRect[] = [];
				for (const mt of text.data.matchAll(/\p{L}+/gu)) {
					const r = document.createRange();
					r.setStart(text, mt.index!);
					r.setEnd(text, mt.index! + mt[0].length);
					words.push(...r.getClientRects());
				}
				const radius = getComputedStyle(els[0]).borderTopLeftRadius;
				const lineH = parseFloat(getComputedStyle(p).lineHeight);
				const rows = [...new Set(boxes.map((b) => Math.round(b.top)))].sort((a, b) => a - b);
				return {
					radius, lineH, n: boxes.length, words: words.length,
					heights: boxes.map((b) => b.height),
					padX: boxes.map((b, i) => [words[i].left - b.left, b.right - words[i].right]),
					padY: boxes.map((b, i) => (b.height - words[i].height) / 2),
					overlap: boxes.some((b, i) => i > 0 && Math.abs(b.top - boxes[i - 1].top) < 2 && b.left < boxes[i - 1].right - 0.5),
					rowGap: rows.length > 1 ? Math.min(...rows.slice(1).map((r, i) => r - rows[i])) - Math.max(...boxes.map((b) => b.height)) : 99,
					inside: boxes.every((b) => b.left >= pr.left - 5 && b.right <= pr.right + 5)
				};
			});
			expect(m.radius).toBe('4px');
			expect(m.n).toBe(m.words);
			expect(Math.max(...m.heights) - Math.min(...m.heights)).toBeLessThan(0.6); // one height
			for (const y of m.padY) expect(y).toBeCloseTo(2, 0); // about 2px above and below the glyph box
			for (const [l, r] of m.padX) { expect(l).toBeGreaterThan(1); expect(l).toBeLessThanOrEqual(4.5); expect(r).toBeLessThanOrEqual(4.5); }
			expect(m.overlap).toBe(false); // translucent tints never double up
			expect(m.rowGap).toBeGreaterThanOrEqual(6); // clear space between lines of boxes (Flutter runSpacing 8)
			expect(m.heights[0]).toBeLessThan(m.lineH - 6);
		});
	}

	test('the chips are behind the text and add no layout: the text does not move, selection and taps still work', async ({ page }) => {
		await page.goto('/lesson/fs_long');
		await ready(page);
		await expect.poll(() => chips(page, '0')).toBeGreaterThan(20);
		const before = await page.locator('p[data-i="0"]').boundingBox();
		await page.evaluate(() => document.querySelectorAll('#lesson-text .wb').forEach((e) => ((e as HTMLElement).style.display = 'none')));
		const after = await page.locator('p[data-i="0"]').boundingBox();
		expect(after).toEqual(before);
		const z = await page.evaluate(() => getComputedStyle(document.querySelector('#lesson-text .wb')!).zIndex);
		expect(z).toBe('-1');
		await expect(page.locator('p[data-i="0"]')).toHaveText(/^The /); // the layer holds no text
	});

	test('a 5000-word lesson stays responsive: only the paragraphs near the screen have chips, scrolling and a status change are quick', async ({ page }) => {
		await page.route('https://translate.googleapis.com/**', (r) => r.fulfill({ json: [[['hola', 'x', null, null, 1]], null, 'en'] }));
		await seedFake(page, { sessionUid: 'u1', users: { u1: USER } });
		await page.goto('/lesson/fs_long');
		await ready(page);
		await expect.poll(() => chips(page, '0')).toBeGreaterThan(20);
		const stats = await page.evaluate(async () => {
			const long: number[] = [];
			const po = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(e.duration)));
			po.observe({ entryTypes: ['longtask'] });
			let maxChips = 0;
			const step = async (y: number) => {
				window.scrollTo(0, y);
				await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
				maxChips = Math.max(maxChips, document.querySelectorAll('#lesson-text .wb i').length);
			};
			const t0 = performance.now();
			for (let i = 1; i <= 60; i++) await step(i * 900);
			const scrollMs = performance.now() - t0;
			await step(document.documentElement.scrollHeight);
			await new Promise((r) => setTimeout(r, 200));
			return { maxChips, scrollMs, longest: Math.max(0, ...long), total: document.querySelectorAll('#lesson-text .wb i').length };
		});
		expect(stats.maxChips).toBeLessThan(800); // paragraphs near the screen only (about 340 measured), never all 5000 words
		expect(stats.longest).toBeLessThan(250);
		expect(stats.scrollMs / 60).toBeLessThan(120);
		// a status change repaints the visible words quickly
		await page.evaluate(() => window.scrollTo(0, 0));
		await expect.poll(() => chips(page, '0')).toBeGreaterThan(20);
		await mockTranslation(page);
		await tapWord(page, 0, 'lighthouse');
		await expect(page.getByTestId('translation')).toHaveText(CARD_TRANSLATION);
		await page.evaluate(() => {
			(window as any).__t0 = performance.now();
			new MutationObserver((_, o) => {
				if (document.querySelector('#lesson-text .wb i[data-s="2"]')) {
					(window as any).__ms = performance.now() - (window as any).__t0;
					o.disconnect();
				}
			}).observe(document.querySelector('#lesson-text')!, { subtree: true, attributes: true, childList: true });
		});
		await page.getByTestId('save-2').click();
		await expect.poll(() => page.evaluate(() => (window as any).__ms ?? null), { timeout: 3000 }).not.toBeNull();
		const ms = await page.evaluate(() => (window as any).__ms as number);
		expect(ms).toBeLessThan(1000); // click to repainted chip, including the fake backend round trip
	});
});

test.describe('word colours as a guest', () => {
	test('every word is new (blue); axe stays clean in light, dark and each reader theme', async ({ page }) => {
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect.poll(() => chips(page, '0'), { timeout: 2000 }).toBeGreaterThan(0);
		for (const scheme of ['light', 'dark'] as const) {
			for (const theme of ['sepia', 'dark', 'light']) {
				await page.emulateMedia({ colorScheme: scheme });
				await page.evaluate((th) => (document.documentElement.dataset.readerTheme = th), theme);
				// The 150ms colour transitions (links, the back pill) must settle: axe would blend a half-faded colour into a false hit.
				await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
				const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
				expect(results.violations.map((v) => `${scheme}/${theme}: ${v.id}`)).toEqual([]);
			}
		}
	});
});

// ---------- playback ----------
test.describe('playback', () => {
	test('audio plays through a media element, active sentence follows, resume key is written', async ({ page }) => {
		await mockTranslation(page);
		const audioRequests: string[] = [];
		page.on('request', (r) => r.url().includes('/media/test.wav') && audioRequests.push(r.url()));
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		expect(audioRequests).toHaveLength(0); // nothing is fetched before Play
		await page.getByTestId('play').click();
		await expect(page.locator('p[aria-current="true"]')).toHaveAttribute('data-i', '0');
		await expect(page.locator('p[aria-current="true"]')).toHaveAttribute('data-i', '1', { timeout: 10_000 });
		expect(audioRequests.length).toBeGreaterThan(0);
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		await page.goto('/lesson/fx_story_en'); // leaving fires pagehide -> resume saved
		const resume = (await lsJson(page, 'lesson_resume_v1:guest:en')) as string[];
		expect(resume[0]).toBe('fx_audio_en');
		expect(resume[1]).toBe('0');
		expect(Number(resume[2])).toBeGreaterThan(900);
	});

	test('sentence mode shows one sentence at a time; Play plays only that sentence; next and swipe move on', async ({ page }) => {
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.getByLabel('Sentence mode').check();
		const shown = page.locator('#lesson-text p:visible');
		await expect(shown).toHaveCount(1);
		await expect(shown).toHaveAttribute('data-i', '0');
		await expect(page.getByTestId('sentence-count')).toHaveText('1 / 3');
		await page.getByTestId('play').click(); // plays only sentence 0 (0.0 to 1.0 s), then stops
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		await expect(page.getByTestId('play')).toHaveAccessibleName('Play', { timeout: 4000 });
		await expect(shown).toHaveAttribute('data-i', '0');
		await page.getByRole('button', { name: 'Next sentence' }).click();
		await expect(shown).toHaveAttribute('data-i', '1');
		await expect(page.getByTestId('sentence-count')).toHaveText('2 / 3');
		// a quick swipe to the left moves to the next sentence
		// (sent in one go inside the page: under a loaded test run, separate mouse moves can outlast the 300 ms swipe window)
		await shown.evaluate((p) => {
			const r = p.getBoundingClientRect();
			const y = r.top + r.height / 2;
			const at = (type: string, x: number) => new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerType: 'touch' });
			p.dispatchEvent(at('pointerdown', r.left + r.width * 0.8));
			p.dispatchEvent(at('pointerup', r.left + r.width * 0.2));
		});
		await expect(shown).toHaveAttribute('data-i', '2');
		await page.getByLabel('Sentence mode').uncheck();
		await expect(page.locator('#lesson-text p:visible')).toHaveCount(3);
	});

	test('sentence mode: Translate Sentence shows MyMemory and Google under the sentence, hides again, and resets on the next sentence', async ({ page }) => {
		const asked: string[] = [];
		await page.route('https://translate.googleapis.com/**', (r) => {
			asked.push(new URL(r.request().url()).searchParams.get('q') ?? '');
			return r.fulfill({ json: [[['google says', 'x', null, null, 1]], null, 'en'] });
		});
		await page.route('https://api.mymemory.translated.net/**', (r) => r.fulfill({ json: { responseData: { translatedText: 'mymemory says' } } }));
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.getByLabel('Sentence mode').check();
		const panel = page.getByTestId('sentence-translation');
		const toggle = panel.getByTestId('sentence-tr-toggle');
		await expect(toggle).toHaveText('Translate Sentence');
		// right under the visible sentence card
		const card = await page.locator('#lesson-text p:visible').boundingBox();
		const box = await toggle.boundingBox();
		expect(box!.y).toBeGreaterThan(card!.y + card!.height - 1);
		await toggle.click();
		await expect(panel.getByTestId('sentence-tr-mymemory')).toHaveText('mymemory says');
		await expect(panel.getByTestId('sentence-tr-google')).toHaveText('google says');
		expect(asked[0]).toBe(await page.locator('#lesson-text p:visible').innerText());
		await expect(toggle).toHaveText('Hide Translation');
		await toggle.click();
		await expect(panel.getByTestId('sentence-tr-google')).toHaveCount(0);
		await toggle.click();
		await expect(panel.getByTestId('sentence-tr-google')).toBeVisible();
		await page.getByRole('button', { name: 'Next sentence' }).click();
		await expect(panel.getByTestId('sentence-tr-google')).toHaveCount(0);
		await expect(toggle).toHaveText('Translate Sentence');
		await page.getByLabel('Sentence mode').uncheck();
		await expect(panel).toHaveCount(0);
	});

	test('sentence mode: when no service answers, Retry Translation asks again', async ({ page }) => {
		let fail = true;
		await page.route('https://translate.googleapis.com/**', (r) => (fail ? r.fulfill({ status: 500 }) : r.fulfill({ json: [[['back again', 'x', null, null, 1]], null, 'en'] })));
		await page.route('https://api.mymemory.translated.net/**', (r) => (fail ? r.fulfill({ status: 500 }) : r.fulfill({ json: { responseData: { translatedText: 'back again' } } })));
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.getByLabel('Sentence mode').check();
		await page.getByTestId('sentence-tr-toggle').click();
		const retry = page.getByTestId('sentence-tr-retry');
		await expect(retry).toHaveText('Retry Translation');
		fail = false;
		await retry.click();
		// the same answer from both services shows once
		await expect(page.getByTestId('sentence-tr-google')).toHaveText('back again');
		await expect(page.getByTestId('sentence-tr-mymemory')).toHaveCount(0);
	});

	test('the embedded YouTube player has its own captions turned off (the reader draws the sentence captions)', async ({ page }) => {
		await page.route('https://www.youtube.com/iframe_api', (r) =>
			r.fulfill({
				contentType: 'text/javascript',
				body: `window.__ytCalls=[];window.YT={Player:class{constructor(el,o){this.s=2;window.__ytVars=o.playerVars;el.setAttribute('data-yt',o.videoId);setTimeout(()=>o.events.onReady(),0)}
				unloadModule(n){window.__ytCalls.push(n)}playVideo(){this.s=1}pauseVideo(){this.s=2}seekTo(){}getCurrentTime(){return 0.5}getDuration(){return 4}getPlayerState(){return this.s}setPlaybackRate(){}destroy(){}}};
				window.onYouTubeIframeAPIReady&&window.onYouTubeIframeAPIReady();`
			})
		);
		await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204 }));
		await page.goto('/lesson/yt_AAAAAAAAAAA');
		await ready(page);
		await page.getByTestId('play').click();
		await expect(page.locator('[data-yt="AAAAAAAAAAA"]')).toHaveCount(1);
		await expect.poll(() => page.evaluate(() => (window as any).__ytCalls)).toEqual(expect.arrayContaining(['captions', 'cc']));
		expect(await page.evaluate(() => (window as any).__ytVars.cc_load_policy)).toBe(0);
	});

	test('YouTube lessons load the IFrame API only after Play (thumbnail facade before)', async ({ page }) => {
		const hits: string[] = [];
		await page.route('https://www.youtube.com/iframe_api', (r) => {
			hits.push(r.request().url());
			return r.fulfill({
				contentType: 'text/javascript',
				body: `window.YT={Player:class{constructor(el,o){this.s=2;this.o=o;el.setAttribute('data-yt',o.videoId);setTimeout(()=>o.events.onReady(),0)}
				playVideo(){this.s=1}pauseVideo(){this.s=2}seekTo(){}getCurrentTime(){return 0.5}getDuration(){return 4}getPlayerState(){return this.s}setPlaybackRate(){}destroy(){}}};
				window.onYouTubeIframeAPIReady&&window.onYouTubeIframeAPIReady();`
			});
		});
		await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204 }));
		await page.goto('/lesson/yt_AAAAAAAAAAA');
		await ready(page);
		await page.waitForTimeout(500);
		expect(hits).toHaveLength(0);
		await expect(page.locator('[data-media] img')).toHaveAttribute('src', /i\.ytimg\.com\/vi\/AAAAAAAAAAA/);
		await page.getByTestId('play').click();
		await expect(page.locator('[data-yt="AAAAAAAAAAA"]')).toHaveCount(1);
		expect(hits).toHaveLength(1);
	});

	test('text-only lessons use speechSynthesis, one sentence at a time', async ({ page }) => {
		await page.addInitScript(() => {
			const spoken: Array<{ text: string; lang: string }> = [];
			(window as unknown as { __spoken: typeof spoken }).__spoken = spoken;
			class U {
				text: string; lang = ''; rate = 1; onend: (() => void) | null = null; onerror: (() => void) | null = null;
				constructor(t: string) { this.text = t; }
			}
			(window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = U;
			Object.defineProperty(window, 'speechSynthesis', {
				value: { speak(u: U) { spoken.push({ text: u.text, lang: u.lang }); setTimeout(() => u.onend?.(), 30); }, cancel() {} }
			});
		});
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('play').click();
		await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: unknown[] }).__spoken.length)).toBe(3);
		const spoken = await page.evaluate(() => (window as unknown as { __spoken: Array<{ text: string; lang: string }> }).__spoken);
		expect(spoken.map((s) => s.text)).toEqual(['Hello world.', "It's a nice day.", "Don't panic!"]);
		expect(spoken[0].lang).toBe('en');
	});
});

// ---------- signed in (fake Firebase backend, e2e build only) ----------
test.describe('signed in', () => {
	const seed = { sessionUid: 'u1', users: { u1: USER } };

	test('saving a word writes exactly the Flutter field set, and recolours within 1 s', async ({ page }) => {
		await mockTranslation(page);
		await seedFake(page, seed);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect.poll(() => page.evaluate(() => localStorage.getItem('fluly_web.signed_in'))).toBe('1');
		await expect(page.getByTestId('sign-in')).toHaveCount(0);
		await tapWord(page, 0, 'world');
		await expect(page.getByTestId('translation')).toHaveText(CARD_TRANSLATION);
		await page.getByTestId('save-2').click();
		await expect.poll(() => page.evaluate(() => (window as any).__flulyFake.vocabWrites.length)).toBe(1);
		const w = await page.evaluate(() => (window as any).__flulyFake.vocabWrites[0]);
		expect(w.uid).toBe('u1');
		expect(w.id).toBe('world');
		expect(Object.keys(w.write).sort()).toEqual(
			['baseForm', 'language', 'lastReviewed', 'learnedAt', 'sentenceContext', 'sourceVideoUrl', 'status', 'timesEncountered', 'timestamp', 'translation', 'word', 'xpGained'].sort()
		);
		expect(w.write).toMatchObject({
			word: 'world', language: 'en', translation: TRANSLATION, status: 2, sourceVideoUrl: null, timestamp: null, sentenceContext: null,
			xpGained: { $increment: 6 }, timesEncountered: { $increment: 1 }, lastReviewed: { $serverTimestamp: true }
		});
		expect(w.write.learnedAt).toHaveProperty('$timestamp');
		await expect
			.poll(() => chips(page, '2'), { timeout: 1000 })
			.toBe(1);
		// the word's chip changed colour from blue to the status 2 yellow, and 'Hello' stays blue
		expect(await page.evaluate(() => getComputedStyle(document.querySelector('p[data-i="0"] .wb i[data-s="2"]')!).backgroundColor)).toBe('rgb(255, 245, 157)');
	});

	test('vocabulary listener: opened once for the signed-in user, removed on sign-out', async ({ page }) => {
		await seedFake(page, seed);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect.poll(() => page.evaluate(() => (window as any).__flulyFake.listeners)).toBe(1);
		await page.evaluate(() => (window as any).__flulyFake.setSession(null)); // signed out elsewhere (Settings or another tab)
		await expect.poll(() => page.evaluate(() => (window as any).__flulyFake.listeners)).toBe(0);
		await expect(page.getByTestId('sign-in')).toBeVisible();
	});

	test('saved words from another session are coloured on load', async ({ page }) => {
		await seedFake(page, { ...seed, vocab: { u1: { hello: { word: 'Hello', language: 'en', status: 4, translation: 'hola' } } } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect.poll(() => chips(page, '4'), { timeout: 2000 }).toBe(1);
	});

	test('word colours: unseen words blue, 1 to 4 tinted, Known has no tint', async ({ page }) => {
		await seedFake(page, { ...seed, vocab: { u1: { hello: { word: 'Hello', language: 'en', status: 5, translation: 'hola' }, world: { word: 'world', language: 'en', status: 3, translation: 'mundo' } } } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await expect.poll(() => chips(page, '3'), { timeout: 2000 }).toBe(1);
		expect(await chips(page, '0')).toBeGreaterThan(0);
		expect(await chips(page, '5')).toBe(1); // Known: its chip exists but is not painted
		expect(await page.evaluate(() => getComputedStyle(document.querySelector('.wb i[data-s="5"]')!).display)).toBe('none');
		const colours = await page.evaluate(() => {
			const c = (s: string) => getComputedStyle(document.querySelector(`#lesson-text .wb i[data-s="${s}"]`)!).backgroundColor;
			return [c('0'), c('3')];
		});
		expect(colours).toEqual(['rgba(33, 150, 243, 0.15)', 'rgb(255, 204, 128)']);
	});

	test('free-tier dictionary limit: 500 per local day blocks the lookup; transaction increments below it', async ({ page }) => {
		await mockTranslation(page);
		await page.goto('/lesson/fx_story_en'); // to read the browser's local date
		const today = await todayInBrowser(page);
		await seedFake(page, { ...seed, usage: { u1: { date: today, count: 499 } } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'Hello');
		await expect(page.getByTestId('word-card')).toBeVisible();
		expect(await page.evaluate(() => (window as any).__flulyFake.usage.u1)).toEqual({ date: today, count: 500 });
		await page.keyboard.press('Escape');
		await tapWord(page, 1, 'nice');
		await expect(page.getByTestId('notice')).toHaveAttribute('data-kind', 'free-lookups');
	});

	test('premium users skip the dictionary limit', async ({ page }) => {
		await mockTranslation(page);
		await seedFake(page, { sessionUid: 'u1', users: { u1: { ...USER, profile: { ...USER.profile, isPremium: true } } }, usage: {} });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'Hello');
		await expect(page.getByTestId('word-card')).toBeVisible();
		expect(await page.evaluate(() => (window as any).__flulyFake.usage.u1 ?? null)).toBeNull();
	});

	test('Google popup sign-in from the lesson page keeps the page, playback and scroll in place', async ({ page }) => {
		await seedFake(page, { sessionUid: null, googleUid: 'u1', users: { u1: USER } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.evaluate(() => window.scrollTo(0, 5));
		const url = page.url();
		await page.getByTestId('sign-in').click();
		await expect(page.getByTestId('signin-dialog')).toBeVisible();
		await page.getByTestId('google').click();
		await expect(page.getByTestId('signin-dialog')).toHaveCount(0);
		await expect.poll(() => page.evaluate(() => localStorage.getItem('fluly_web.signed_in'))).toBe('1');
		expect(page.url()).toBe(url);
	});

	test('email sign-in requires a verified email', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: { u2: { email: 'new@example.com', password: 'secret', verified: false, profile: USER.profile } } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await page.getByTestId('sign-in').click();
		await page.getByLabel('Email').fill('new@example.com');
		await page.getByLabel('Password').fill('secret');
		await page.getByTestId('email-submit').click();
		await expect(page.getByTestId('signin-error')).toContainText('Email not verified');
		await expect(page.getByTestId('sign-in')).toBeVisible();
	});

	test('guest journal migrates exactly once and the guest keys are cleared', async ({ page }) => {
		await mockTranslation(page);
		await seedFake(page, { sessionUid: null, googleUid: 'u1', users: { u1: USER } });
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		await tapWord(page, 0, 'world');
		await expect(page.getByTestId('translation')).toHaveText(CARD_TRANSLATION);
		await page.getByTestId('save-1').click();
		await page.keyboard.press('Escape');
		await page.getByTestId('sign-in').click();
		await page.getByTestId('google').click();
		await expect.poll(() => page.evaluate(() => (window as any).__flulyFake.migrations.length)).toBe(1);
		const m = await page.evaluate(() => (window as any).__flulyFake.migrations[0]);
		expect(m.uid).toBe('u1');
		expect(Object.keys(m.journal.words)).toEqual(['en:world']);
		expect(await lsJson(page, 'guest_learning_journal_v2')).toBeNull();
		expect(await lsJson(page, 'guest_learning_id_v2')).toBeNull();
		// sign out and in again: nothing left to migrate, nothing duplicated
		await page.evaluate(() => (window as any).__flulyFake.setSession(null)); // signed out elsewhere (Settings or another tab)
		await page.getByTestId('sign-in').click();
		await page.getByTestId('google').click();
		await expect(page.getByTestId('sign-in')).toHaveCount(0);
		await page.waitForTimeout(300);
		expect(await page.evaluate(() => (window as any).__flulyFake.migrations.length)).toBe(1);
	});

	test('signed-in session leaves no user data in Cache Storage', async ({ page }) => {
		await seedFake(page, seed);
		await page.goto('/lesson/fx_story_en');
		await ready(page);
		expect(await page.evaluate(() => caches.keys())).toEqual([]);
	});

	test("an id that is not public but is the user's own lesson renders client-side, noindex", async ({ page }) => {
		await seedFake(page, { ...seed, ownLessons: { 'u1/own_1': { title: 'My Own Lesson', language: 'en', content: 'Mine. Yes.', sentences: ['Mine.', 'Yes.'] } } });
		await page.goto('/lesson/own_1');
		await expect(page.locator('h1')).toHaveText('My Own Lesson', { timeout: 5000 });
		await expect(page.locator('p[data-i="0"]')).toHaveText('Mine.');
		await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
	});
});

// ---------- UI localisation ----------
test.describe('UI language', () => {
	test.describe('Spanish browser', () => {
		test.use({ locale: 'es-ES' });
		test('chrome is translated from the pruned Flutter translations; lesson text keeps its own lang', async ({ page }) => {
			await page.goto('/lesson/fx_audio_en');
			await ready(page);
			await expect(page.getByTestId('play')).toHaveAccessibleName('Reproducir');
			await expect(page.locator('html')).toHaveAttribute('lang', 'es');
			await expect(page.locator('article')).toHaveAttribute('lang', 'en');
		});
	});
	test.describe('Arabic browser', () => {
		test.use({ locale: 'ar-EG' });
		test('UI direction becomes rtl while an English lesson stays ltr', async ({ page }) => {
			await page.goto('/lesson/fx_story_en');
			await ready(page);
			await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
			await expect(page.locator('article')).toHaveAttribute('dir', 'ltr');
		});
	});
});
