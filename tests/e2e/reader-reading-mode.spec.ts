import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { ready, test } from './helpers';

test.use({ locale: 'en-US' });
const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));

// A YouTube mock whose clock runs while it plays, that records its seeks, and that reports its state to the page.
async function stubYouTube(page: Page) {
	await page.route('https://www.youtube.com/iframe_api', (r) =>
		r.fulfill({
			contentType: 'text/javascript',
			body: `window.__seeks=[];window.__ytState=2;window.YT={Player:class{constructor(el,o){this.s=2;this.t=0;this.at=0;el.setAttribute('data-yt',o.videoId);window.__ytEl=el;setTimeout(()=>o.events.onReady(),0)}
			now(){return this.s===1?this.t+(performance.now()-this.at)/1000:this.t}
			playVideo(){this.t=this.now();this.at=performance.now();this.s=1;window.__ytState=1}pauseVideo(){this.t=this.now();this.s=2;window.__ytState=2}
			seekTo(x){this.t=x;this.at=performance.now();window.__seeks.push(x)}getCurrentTime(){return this.now()}getDuration(){return 600}getPlayerState(){return this.s}setPlaybackRate(){}destroy(){}unloadModule(){}}};
			window.onYouTubeIframeAPIReady&&window.onYouTubeIframeAPIReady();`
		})
	);
	await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204 }));
}

const LESSONS = [
	{ id: 'yt_AAAAAAAAAAA', kind: 'YouTube', before: stubYouTube },
	{ id: 'fs_video', kind: 'HTML5 video', before: async () => undefined }
] as const;
const KEY = 'fluly_web.reading_mode';
const playing = (page: Page, id: string) =>
	id.startsWith('yt_') ? page.evaluate(() => (window as unknown as { __ytState: number }).__ytState === 1) : page.evaluate(() => { const v = document.querySelector('video'); return !!v && !v.paused; });
const visibleSentences = (page: Page) => page.locator('#lesson-text p:visible');
const offscreen = (page: Page) =>
	page.locator('.lesson [data-media]').evaluate((el) => {
		const r = el.getBoundingClientRect();
		return r.right <= 0 || r.bottom <= 0 || getComputedStyle(el).opacity === '0';
	});

for (const [w, h] of [[1440, 900], [390, 844]] as const) {
	for (const lesson of LESSONS) {
		test.describe(`reading mode: ${lesson.kind} at ${w}`, () => {
			test.use({ viewport: { width: w, height: h } });

			test('collapses the video, shows all sentences, keeps the audio playing; sentence taps seek without reopening; off shows the video again', async ({ page }) => {
				await lesson.before(page);
				await page.goto(`/lesson/${lesson.id}`);
				await ready(page);
				const media = page.locator('.lesson [data-media]');
				const toggle = page.getByTestId('video-toggle');
				const total = await page.locator('#lesson-text p').count();
				expect(total).toBeGreaterThan(1);
				const tap = Math.min(2, total - 1);
				// open the video first (the workspace shows one sentence), then turn reading mode on
				await toggle.click();
				await expect(toggle).toHaveAttribute('aria-pressed', 'false');
				await page.getByTestId('play').click();
				await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
				await expect.poll(() => playing(page, lesson.id)).toBe(true);
				if (w > 900) await expect(visibleSentences(page)).toHaveCount(1);
				await toggle.click();
				await expect(toggle).toHaveAttribute('aria-pressed', 'true');
				await expect(media).toHaveAttribute('data-collapsed', '');
				expect(await offscreen(page)).toBe(true);
				await expect(visibleSentences(page)).toHaveCount(total);
				const col = (await page.locator('article.lesson').boundingBox())!;
				expect(col.width).toBeLessThanOrEqual(900); // the normal reader width
				// the audio never stopped
				await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
				expect(await playing(page, lesson.id)).toBe(true);
				// next sentence moves the highlight with the video hidden
				const before = await page.locator('#lesson-text p[aria-current="true"]').getAttribute('data-i');
				await page.getByRole('button', { name: 'Next sentence' }).click();
				await expect.poll(() => page.locator('#lesson-text p[aria-current="true"]').getAttribute('data-i')).not.toBe(before);
				// a sentence tap plays from there and does not reopen the video
				await page.getByTestId('play').click();
				await expect(page.getByTestId('play')).toHaveAccessibleName('Play');
				await page.locator(`#lesson-text p[data-i="${tap}"]`).click({ position: { x: 4, y: 4 } });
				await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
				await expect(media).toHaveAttribute('data-collapsed', '');
				await expect.poll(() => playing(page, lesson.id)).toBe(true);
				await expect(page.locator(`#lesson-text p[data-i="${tap}"]`)).toHaveAttribute('aria-current', 'true');
				// off: the video is back, still playing, the workspace layout returns
				await toggle.click();
				await expect(toggle).toHaveAttribute('aria-pressed', 'false');
				await expect(media).not.toHaveAttribute('data-collapsed', '');
				await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
				expect(await playing(page, lesson.id)).toBe(true);
				if (w > 900) await expect(visibleSentences(page)).toHaveCount(1);
			});

			test('the choice is remembered by the next lesson, which plays without opening the video; Lesson complete follows the full text', async ({ page }) => {
				await lesson.before(page);
				await page.addInitScript((k) => localStorage.setItem(k, '1'), KEY);
				await page.goto(`/lesson/${lesson.id}`);
				await ready(page);
				const toggle = page.getByTestId('video-toggle');
				await expect(toggle).toHaveAttribute('aria-pressed', 'true');
				await page.getByTestId('play').click();
				await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
				await expect.poll(() => playing(page, lesson.id)).toBe(true);
				await expect(page.locator('.lesson [data-media]')).toHaveAttribute('data-collapsed', '');
				await expect(visibleSentences(page)).toHaveCount(await page.locator('#lesson-text p').count());
				await expect(page.getByTestId('finish')).toBeVisible(); // like a text lesson: after all the text
				await toggle.click();
				expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('0');
				await toggle.click();
				expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('1');
			});

			test('fullscreen turns reading mode off for its duration and puts it back', async ({ page }) => {
				await lesson.before(page);
				await page.addInitScript((k) => localStorage.setItem(k, '1'), KEY);
				await page.goto(`/lesson/${lesson.id}`);
				await ready(page);
				const media = page.locator('.lesson [data-media]');
				const toggle = page.getByTestId('video-toggle');
				await expect(media).toHaveAttribute('data-collapsed', '');
				await page.getByTestId('fullscreen-toggle').click();
				await expect(page.locator('html')).toHaveAttribute('data-reader-fs', '');
				await expect(media).not.toHaveAttribute('data-collapsed', '');
				await expect(toggle).toBeDisabled();
				await page.keyboard.press('Escape');
				await expect(page.locator('html')).not.toHaveAttribute('data-reader-fs', '');
				await expect(media).toHaveAttribute('data-collapsed', '');
				await expect(toggle).toHaveAttribute('aria-pressed', 'true');
				await expect(toggle).toBeEnabled();
				expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe('1'); // fullscreen did not change the saved choice
			});

			for (const scheme of ['light', 'dark'] as const) {
				test(`no accessibility violations in reading mode (${scheme})`, async ({ page }) => {
					await lesson.before(page);
					await page.emulateMedia({ colorScheme: scheme });
					await page.addInitScript((k) => localStorage.setItem(k, '1'), KEY);
					await page.goto(`/lesson/${lesson.id}`);
					await ready(page);
					await page.getByTestId('play').click();
					await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
					await settle(page);
					const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
					expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
				});
			}
		});
	}
}

test('Reading mode is also a switch in the reader tools, and a text lesson has neither', async ({ page }) => {
	await stubYouTube(page);
	await page.goto('/lesson/yt_AAAAAAAAAAA');
	await ready(page);
	await page.getByTestId('tools-open').click();
	const sw = page.getByTestId('tools-reading-mode');
	await expect(sw).toBeChecked();
	await sw.click();
	await expect(page.locator('.lesson [data-media]')).not.toHaveAttribute('data-collapsed', '');
	await page.goto('/lesson/fx_story_en');
	await ready(page);
	await expect(page.getByTestId('video-toggle')).toHaveCount(0);
	await page.getByTestId('tools-open').click();
	await expect(page.getByTestId('tools-reading-mode')).toHaveCount(0);
});

test.describe('RTL', () => {
	test.use({ viewport: { width: 390, height: 844 } });
	test('the control and the hidden player stay off-screen without horizontal scroll', async ({ page }) => {
		await stubYouTube(page);
		await page.addInitScript((k) => localStorage.setItem(k, '1'), KEY);
		await page.goto('/lesson/yt_AAAAAAAAAAA');
		await ready(page);
		await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		await expect(page.getByTestId('video-toggle')).toBeVisible();
	});
});
