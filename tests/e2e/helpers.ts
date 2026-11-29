import { expect, type Page } from '@playwright/test';

export const TRANSLATION = 'hola mock';

/** Mock the translation endpoints: tests never reach Google/MyMemory. */
export async function mockTranslation(page: Page, text = TRANSLATION): Promise<void> {
	await page.route('https://translate.googleapis.com/**', (r) =>
		r.fulfill({ json: [[[text, 'x', null, null, 1]], null, 'en'] })
	);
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
	// The session has resolved once the nav shows Sign in (guest) or Sign out (signed in).
	await page.locator('[data-testid="sign-in"], nav button:has-text("Sign out"), nav button:has-text("Cerrar")').first().waitFor();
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

/** Fills the onboarding birth-date step (an adult by default) and continues. */
export async function enterBirthday(page: Page, year = 1990, month = 1, day = 15): Promise<void> {
	await page.getByTestId('b-date').fill(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
	await page.getByTestId('b-next').click();
}
