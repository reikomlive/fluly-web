import { expect } from '@playwright/test';
import { ready, seedFake, test } from './helpers';

test.use({ locale: 'en-US' });

test.describe('reading mode', () => {
	test('a lesson has no site header and no Learn navigation, only the way back; app screens keep both', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"en"'));
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await page.mouse.move(200, 200);
		await page.mouse.wheel(0, 200);
		await expect(page.getByTestId('reader-exit')).toBeVisible();
		await expect(page.locator('header.site-header, [data-testid^="tab-"]')).toHaveCount(0);
		await page.getByTestId('reader-exit').click();
		await expect(page).toHaveURL(/\/home$/); // opened directly: Back goes Home
		await expect(page.getByTestId('tab-home')).toBeVisible();
		await expect(page.getByTestId('reader-exit')).toHaveCount(0);
	});

	test('Back returns to the screen the lesson was opened from', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.addInitScript(() => localStorage.setItem('flutter.guest_language_code', '"fr"'));
		await page.goto('/home/browse?type=stories');
		await page.getByTestId('lesson-card').first().click();
		await expect(page).toHaveURL(/\/lesson\//);
		await page.getByTestId('reader-exit').click();
		await expect(page).toHaveURL(/\/home\/browse\?type=stories$/);
	});

	test('the control bar floats at the width of the reading column, on desktop and phone', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		for (const [w, h] of [[1280, 860], [390, 844]] as const) {
			await page.setViewportSize({ width: w, height: h });
			await page.goto('/lesson/fx_audio_en');
			await ready(page);
			const bar = (await page.getByTestId('lesson-bar').boundingBox())!;
			const text = (await page.locator('article.lesson').boundingBox())!;
			expect(Math.abs(bar.width - Math.min(text.width, w - 16))).toBeLessThan(2);
			expect(Math.abs(bar.x - (text.x + (text.width - bar.width) / 2))).toBeLessThan(2);
			expect(h - (bar.y + bar.height)).toBeGreaterThanOrEqual(10); // floats above the bottom edge
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		}
	});
});

test.describe('long lesson titles', () => {
	test('show two lines; the chevron opens the full title and closes it again; short titles have no chevron', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/lesson/fs_long_title');
		const h1 = page.locator('h1');
		await expect(h1).toContainText('far past two lines'); // the whole title stays in the page
		const lineHeight = await h1.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2);
		expect((await h1.boundingBox())!.height).toBeLessThanOrEqual(lineHeight * 2 + 2);
		const toggle = page.getByTestId('title-toggle');
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-expanded', 'true');
		expect((await h1.boundingBox())!.height).toBeGreaterThan(lineHeight * 3);
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await expect(page.getByTestId('title-toggle')).toHaveCount(0);
	});
});

test('primary buttons stay purple with white text on hover (they used to turn white)', async ({ page }) => {
	await seedFake(page, { sessionUid: null, users: {} });
	await page.goto('/lesson/fx_audio_en');
	await ready(page);
	const play = page.getByTestId('play');
	await play.hover();
	const style = await play.evaluate((el) => {
		const cs = getComputedStyle(el);
		return { color: cs.color, image: cs.backgroundImage, bg: cs.backgroundColor };
	});
	expect(style.color).toBe('rgb(255, 255, 255)');
	expect(style.image).toContain('gradient');
});

test.describe('video lessons', () => {
	async function stubYouTube(page: import('@playwright/test').Page) {
		await page.route('https://www.youtube.com/iframe_api', (r) =>
			r.fulfill({
				contentType: 'text/javascript',
				body: `window.YT={Player:class{constructor(el,o){this.s=2;this.o=o;el.setAttribute('data-yt',o.videoId);setTimeout(()=>o.events.onReady(),0)}
				playVideo(){this.s=1}pauseVideo(){this.s=2}seekTo(){}getCurrentTime(){return 0.5}getDuration(){return 4}getPlayerState(){return this.s}setPlaybackRate(){}destroy(){}}};
				window.onYouTubeIframeAPIReady&&window.onYouTubeIframeAPIReady();`
			})
		);
		await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 204 }));
	}

	test('the video stays pinned at the top while the text scrolls; Reading mode collapses it and the audio keeps playing', async ({ page }) => {
		await stubYouTube(page);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.setViewportSize({ width: 390, height: 520 });
		await page.goto('/lesson/yt_AAAAAAAAAAA');
		await ready(page);
		const media = page.locator('.lesson [data-media]');
		// closed at first: no thumbnail, as the app opens in reading view
		await expect(media).toHaveAttribute('data-collapsed', '');
		expect((await media.boundingBox())!.x + (await media.boundingBox())!.width).toBeLessThan(0); // off-screen, the player stays alive
		const toggle = page.getByTestId('video-toggle');
		await expect(toggle).toHaveAccessibleName('Reading mode');
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await page.getByTestId('play').click(); // Play opens it
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		await expect(media).not.toHaveAttribute('data-collapsed', '');
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		// scroll past the frame while the lesson text is still on screen: the frame stays at the top edge
		await page.evaluate(() => scrollTo(0, (document.querySelector('.lesson [data-media]') as HTMLElement).offsetTop + 60));
		await expect.poll(async () => Math.round((await media.boundingBox())!.y)).toBe(0);
		await toggle.click();
		await expect(media).toHaveAttribute('data-collapsed', '');
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause'); // hiding does not pause
		await toggle.click();
		await expect(media).not.toHaveAttribute('data-collapsed', '');
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
	});

	test('the Reading mode button alone opens the closed video without starting playback', async ({ page }) => {
		await stubYouTube(page);
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/lesson/yt_AAAAAAAAAAA');
		await ready(page);
		await page.getByTestId('video-toggle').click();
		await expect(page.locator('.lesson [data-media]')).not.toHaveAttribute('data-collapsed', '');
		await expect(page.getByTestId('play')).toHaveAccessibleName('Play');
		await expect(page.getByTestId('video-toggle')).toHaveAttribute('aria-pressed', 'false');
	});

	test('a text-only lesson has no video button', async ({ page }) => {
		await seedFake(page, { sessionUid: null, users: {} });
		await page.goto('/lesson/fx_audio_en');
		await ready(page);
		await expect(page.getByTestId('video-toggle')).toHaveCount(0);
	});
});

test('the player bar minimizes to a round button in the bottom start corner, and comes back', async ({ page }) => {
	await seedFake(page, { sessionUid: null, users: {} });
	await page.setViewportSize({ width: 390, height: 700 });
	await page.goto('/lesson/fx_audio_en');
	await ready(page);
	const bar = page.getByTestId('lesson-bar');
	const h = (await bar.boundingBox())!.height;
	expect(h).toBeLessThan(70); // one line on a phone, with the minimize button
	// the busiest bar (video, speed, sentence mode with its counter) stays on one line on a 320 px phone
	await page.setViewportSize({ width: 320, height: 700 });
	await page.getByLabel('Sentence mode').check();
	await expect.poll(async () => (await bar.boundingBox())!.height).toBeLessThan(70);
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	await page.getByLabel('Sentence mode').uncheck();
	await page.setViewportSize({ width: 390, height: 700 });
	await page.getByTestId('bar-minimize').click();
	const restore = page.getByTestId('bar-restore');
	await expect(restore).toBeFocused();
	await expect(page.getByTestId('play')).toHaveCount(0);
	// measured once its short pop-in animation has finished
	await expect.poll(async () => (await restore.boundingBox())!.x).toBeLessThan(20);
	await expect.poll(async () => { const b = (await restore.boundingBox())!; return b.y + b.height; }).toBeGreaterThan(700 - 30);
	await page.reload(); // the choice is kept
	await ready(page);
	await expect(page.getByTestId('bar-restore')).toBeVisible();
	await page.getByTestId('bar-restore').click();
	await expect(page.getByTestId('play')).toBeVisible();
	await expect(page.getByTestId('bar-minimize')).toBeFocused();
});
