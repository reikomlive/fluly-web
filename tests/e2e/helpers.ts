import { expect, test as base, type Page, type Route } from '@playwright/test';
import { planRepair } from '../../src/lib/domain/streak-repair';
import { stateFromMap, stateToMap, type StreakMap } from '../../src/lib/domain/streak';

export const TRANSLATION = 'hola mock';
/** The card shows the merged list (Flutter's TranslationManager): one bullet per distinct source. A save stores TRANSLATION (the Google answer). */
export const CARD_TRANSLATION = `- ${TRANSLATION}`;

/** Mock the translation endpoints: tests never reach Google/MyMemory. */
export async function mockTranslation(page: Page, text = TRANSLATION): Promise<void> {
	await page.route('https://translate.googleapis.com/**', (r) =>
		r.fulfill({ json: [[[text, 'x', null, null, 1]], null, 'en'] })
	);
	await page.route('https://api.dictionaryapi.dev/**', (r) => r.fulfill({ status: 404, json: { title: 'No Definitions Found' } }));
	await page.route('https://api.mymemory.translated.net/**', (r) =>
		r.fulfill({ json: { responseData: { translatedText: text } } })
	);
}

/** Viewport centre of a word inside sentence paragraph `i` (found with the same text the page tokenises). */
export async function wordPoint(page: Page, i: number, word: string): Promise<{ x: number; y: number }> {
	return page.evaluate(
		([idx, w]) => {
			const p = document.querySelector(`p[data-i="${idx}"]`) as HTMLElement;
			p.scrollIntoView({ block: 'center' });
			const node = p.firstChild as Text;
			const at = (node.data as string).indexOf(w as string);
			if (at < 0) throw new Error(`word ${w} not in sentence ${idx}`);
			const r = document.createRange();
			r.setStart(node, at);
			r.setEnd(node, at + (w as string).length);
			const b = r.getBoundingClientRect();
			return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
		},
		[i, word] as const
	);
}

export async function tapWord(page: Page, i: number, word: string): Promise<void> {
	const { x, y } = await wordPoint(page, i, word);
	await page.mouse.click(x, y);
}

/** Wait for hydration + session resolution (the Sign in / Sign out control only renders after both). */
export async function ready(page: Page): Promise<void> {
	// The interactive reader loads on first interaction (or after idle): focusing the text counts as one.
	await expect(async () => {
		await page.locator('#lesson-text').focus(); // retried: an interaction before hydration is not seen by the trigger
		await page.getByTestId('lesson-bar').waitFor({ timeout: 2500 });
	}).toPass({ timeout: 25_000 });
	// The session has resolved once the reader toolbar reports guest or signed-in (it shows Sign in only to guests).
	await page.locator('.account[data-session="guest"], .account[data-session="signed-in"]').first().waitFor({ state: 'attached' });
	await page.waitForFunction(
		() => !!(window as unknown as { __flulyReader?: unknown }).__flulyReader
	);
	await page.waitForTimeout(150);
}

export async function seedFake(page: Page, seed: unknown): Promise<void> {
	// Like the real app, a restored session comes with the non-sensitive signed-in hint (written at sign-in).
	if ((seed as { sessionUid?: string | null }).sessionUid) await page.addInitScript(() => {
		// once per tab: an init script runs on every navigation, and a later sign-out must not be undone by it
		if (!sessionStorage.getItem('__hint_seeded')) {
			sessionStorage.setItem('__hint_seeded', '1');
			localStorage.setItem('fluly_web.signed_in', '1');
		}
	});
	await page.addInitScript((s) => {
		(window as unknown as { __flulyFakeSeed: unknown }).__flulyFakeSeed = s;
	}, seed);
}

export const USER = {
	email: 'learner@example.com',
	verified: true,
	profile: { isPremium: false, nativeLanguage: 'es', currentLanguage: 'en', languageLevels: { en: 'a1' } }
};

/** Local YYYY-MM-DD evaluated in the browser (matches Dart's local date key). */
export const todayInBrowser = (page: Page) =>
	page.evaluate(() => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	});

export function lsJson(page: Page, key: string): Promise<unknown> {
	return page.evaluate((k) => {
		const raw = localStorage.getItem('flutter.' + k);
		return raw === null ? null : JSON.parse(raw);
	}, key);
}

// ---------- Supabase: e2e never reaches the real project ----------
// Every spec imports `test` from here. An auto fixture routes every request to *.supabase.co at the browser-context level, so a page.route in a test
// (which wins over it) is the only way a Supabase call is answered. The defaults below answer the calls that happen in the background of ordinary flows
// (the wallet's coin claim, the LibreTranslate source of a word card). Anything else is NOT sent: it gets a 599 answer and the test fails at its end,
// naming the URL, so a new Supabase call can never reach the real backend through a test that forgot to mock it.
const SUPABASE = /^https:\/\/[^/]+\.supabase\.co\//;

export const test = base.extend<{ supabaseGuard: void }>({
	supabaseGuard: [
		async ({ context }, use) => {
			// The Tatoeba playlist files built from the real releases would add a card to the Guided courses tabs of every signed-in Home test:
			// none unless a test routes its own (page routes win over this one).
			await context.route('**/tatoeba/playlists/**', (route: Route) => route.fulfill({ status: 404, body: '' }));
			const unmocked: string[] = [];
			await context.route(SUPABASE, async (route: Route) => {
				const req = route.request();
				const url = new URL(req.url());
				let body: Record<string, unknown> = {};
				try {
					body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
				} catch {
					// not JSON
				}
				if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
				const json = (data: unknown) => route.fulfill({ json: data, headers: { 'access-control-allow-origin': '*' } });
				if (url.pathname === '/functions/v1/wallet' && body.action === 'streak_claim') return json({ ok: true, credited: 0, coins: 0 });
				if (url.pathname === '/functions/v1/web-tools' && body.action === 'libretranslate') return json({ translation: null, configured: false });
				unmocked.push(`${req.method()} ${url.origin}${url.pathname}${typeof body.action === 'string' ? ` (action ${body.action})` : ''}`);
				return route.fulfill({ status: 599, body: 'unmocked Supabase request in e2e', headers: { 'access-control-allow-origin': '*' } });
			});
			await use();
			expect(unmocked, 'unmocked requests to Supabase (mock them with page.route or mockWallet)').toEqual([]);
		},
		{ auto: true }
	]
});

export interface WalletCall {
	action: string;
	body: Record<string, unknown>;
	authorization: string | undefined;
}

/**
 * The Supabase `wallet` function as a server would answer it (PUBLIC_WALLET_FUNCTION is on in the e2e build). `streak_repair` decides with the same
 * planRepair the old client-side transaction used, from the streak state and balance given here, and keeps the balance between calls;
 * `streak_claim` credits nothing; a successful repair is also written into the fake Firestore (`window.__flulyFake`), as the server's write would be. Returns the calls it saw and the balance it now holds.
 */
export async function mockWallet(
	page: Page,
	o: { coins?: number; isPremium?: boolean; state?: StreakMap | null; uid?: string } = {}
): Promise<{ calls: WalletCall[]; coins: () => number }> {
	let coins = o.coins ?? 0;
	const calls: WalletCall[] = [];
	await page.route('**/functions/v1/wallet', async (route) => {
		const req = route.request();
		if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
		const body = (req.postDataJSON() ?? {}) as Record<string, unknown>;
		calls.push({ action: String(body.action), body, authorization: req.headers()['authorization'] });
		const reply = (status: number, data: unknown) => route.fulfill({ status, json: data, headers: { 'access-control-allow-origin': '*' } });
		if (body.action === 'streak_claim') return reply(200, { ok: true, credited: 0, coins });
		if (body.action !== 'streak_repair') return reply(400, { ok: false, code: 'unknown_action' });
		const state = o.state ?? null;
		if (!state) return reply(200, { ok: false, code: 'not_repairable', coins });
		const plan = planRepair({
			stateDoc: state,
			userDoc: { wallet: { coins }, isPremium: o.isPremium === true },
			fallback: stateFromMap(state),
			now: new Date(),
			timeZoneId: String(body.timeZoneId ?? 'UTC')
		});
		if (!plan) return reply(200, { ok: false, code: coins < (o.isPremium ? 0 : 50) ? 'not_enough_coins' : 'not_repairable', coins });
		coins = plan.result.coinsLeft;
		// The server wrote the repaired state document; the fake Firestore the page reads from has to show it too.
		const saved = { ...stateToMap(plan.result.state), version: 2 };
		await page.evaluate(([uid, doc]) => {
			const f = (window as unknown as { __flulyFake: { streak: Record<string, { state: unknown }> } }).__flulyFake;
			f.streak[uid as string].state = doc;
		}, [o.uid ?? 'u1', saved] as const);
		return reply(200, { ok: true, state: stateToMap(plan.result.state), cost: plan.result.cost, coins, isPremium: plan.result.isPremium });
	});
	return { calls, coins: () => coins };
}
