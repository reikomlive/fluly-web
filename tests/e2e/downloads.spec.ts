import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { seedFake, test } from './helpers';

test.use({ locale: 'en-US' });
const MEDIA = 'http://localhost:4390/media';
const profile = { isPremium: false, nativeLanguage: 'en', currentLanguage: 'fr', targetLanguages: ['fr'], languageLevels: { fr: 'A1' }, displayName: 'Ana', email: 'a@b.c' };
const fake = (page: Page) => page.evaluate(() => (window as any).__flulyFake);
const audio = (id: string, over: Record<string, unknown> = {}) => ({
	id, userId: 'u1', title: `Episode ${id}`, language: 'fr', type: 'audio', content: '', sentences: [], videoUrl: `${MEDIA}/test.wav`, source: 'podcast_rss',
	metadata: { contentType: 'podcast' }, seriesId: 'show', seriesTitle: 'The Show', createdAt: '2026-02-01T00:00:00.000Z', isFavorite: false, isLocal: false, isPublic: false, ...over
});
const signedIn = (lessons: Record<string, Record<string, unknown>>, extra: Record<string, unknown> = {}) => ({
	sessionUid: 'u1', users: { u1: { email: 'a@b.c', profile } }, userLessons: lessons, lessonDocs: lessons, ...extra
});
const menuOf = (page: Page, title: string) => page.getByRole('button', { name: `Options for ${title}`, exact: true });
const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
const axe = async (page: Page) => {
	await settled(page);
	const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
	expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
};
/** The stored files, straight from IndexedDB (the same database Flutter Web uses). */
const stored = (page: Page) =>
	page.evaluate(
		() =>
			new Promise<Array<{ key: string; size: number; type: string }>>((resolve, reject) => {
				const open = indexedDB.open('fluly_offline_audio_v1', 1);
				open.onerror = () => reject(open.error);
				open.onupgradeneeded = () => open.result.createObjectStore('audio');
				open.onsuccess = () => {
					const db = open.result;
					const store = db.transaction('audio', 'readonly').objectStore('audio');
					const keys = store.getAllKeys();
					const values = store.getAll();
					values.onsuccess = () => resolve((keys.result as string[]).map((key, i) => ({ key, size: (values.result[i] as Blob).size, type: (values.result[i] as Blob).type })));
				};
			})
	);
const manifest = (page: Page) => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('flutter.offline_audio_web_manifest_v1') ?? '"[]"')));
const release = (page: Page, key: string) => page.request.post(`${MEDIA}/slow-release?k=${key}`);

test.describe('offline audio downloads', () => {
	test('only audio that may be saved gets Download; the label follows the state', async ({ page }) => {
		const lessons = {
			ep: audio('ep'),
			plain: audio('plain', { source: 'upload', metadata: {} }), // audio of a person's own: no right to save it
			yt: audio('yt', { videoUrl: 'https://www.youtube.com/watch?v=abc', type: 'video' }),
			txt: { id: 'txt', userId: 'u1', title: 'Texte', language: 'fr', type: 'text', content: 'Le chat dort.', sentences: ['Le chat dort.'], createdAt: '2026-02-01T00:00:00.000Z' }
		};
		await seedFake(page, signedIn(lessons));
		await page.goto('/library');
		await menuOf(page, 'Episode ep').click();
		const dlg = page.getByTestId('lesson-options');
		await expect(dlg.getByRole('button')).toHaveText(['AI Rewrite Pro', 'Publish', 'Download', 'Bulk download', 'Favorite', 'Playlist', 'Share', 'Delete']);
		await page.keyboard.press('Escape');
		for (const title of ['Episode plain', 'Episode yt', 'Texte']) {
			await menuOf(page, title).click();
			await expect(page.getByTestId('lesson-options').getByRole('button').first()).toBeVisible();
			await page.waitForTimeout(150);
			await expect(page.getByTestId('opt-download')).toHaveCount(0);
			await page.keyboard.press('Escape');
		}
	});

	test('Download shows progress, lists the lesson in Downloads and stores the file where Flutter Web does', async ({ page }) => {
		await seedFake(page, signedIn({ ep: audio('ep', { videoUrl: `${MEDIA}/slow.wav?k=a1` }) }));
		await page.goto('/library');
		await menuOf(page, 'Episode ep').click();
		await page.getByTestId('opt-download').click();
		const dlg = page.getByTestId('lesson-options');
		await expect(dlg.getByRole('heading')).toHaveText('Downloading podcast');
		const bar = page.getByTestId('download-progress');
		await expect(bar).toHaveAttribute('role', 'progressbar');
		await expect(bar).toHaveAttribute('aria-valuemin', '0');
		await expect(bar).toHaveAttribute('aria-valuemax', '100');
		await expect(async () => {
			const now = Number(await bar.getAttribute('aria-valuenow'));
			expect(now).toBeGreaterThan(10);
			expect(now).toBeLessThan(60);
		}).toPass();
		await expect(page.getByTestId('download-size')).toHaveText(/KB of 62\.5 KB/);
		await expect(page.getByTestId('download-pause')).toBeVisible();
		await axe(page);
		await release(page, 'a1');
		await expect(page.getByTestId('toast')).toHaveText('Audio downloaded and added to Downloads.');
		await expect(dlg).toHaveCount(0);
		await expect(menuOf(page, 'Episode ep')).toBeFocused();

		const files = await stored(page);
		expect(files).toEqual([{ key: 'ep', size: 64044, type: 'audio/wav' }]);
		const [entry] = await manifest(page);
		expect(entry).toMatchObject({ state: 'completed', receivedBytes: 64044, totalBytes: 64044, retryCount: 0, error: null, lesson: { id: 'ep', title: 'Episode ep', videoUrl: `${MEDIA}/slow.wav?k=a1`, content: '', sentences: [], language: 'fr' } });
		const writes = (await fake(page)).playlistWrites;
		expect(writes).toEqual([{ op: 'downloads', uid: 'u1', playlistId: 'downloads_fr', lessonIds: ['ep'], doc: { id: 'downloads_fr', name: 'Downloads', language: 'fr', kind: 'downloads', lessonIds: ['ep'], thumbnailUrl: '' } }]);
		await expect(page.getByTestId('playlists')).toContainText('Downloads');

		await menuOf(page, 'Episode ep').click();
		await expect(page.getByTestId('opt-download')).toHaveText('Remove download');
	});

	test('Remove download deletes the file and the Downloads entry', async ({ page }) => {
		await seedFake(page, signedIn({ ep: audio('ep') }));
		await page.goto('/library');
		await menuOf(page, 'Episode ep').click();
		await page.getByTestId('opt-download').click();
		await expect(page.getByTestId('toast')).toHaveText('Audio downloaded and added to Downloads.');
		await expect.poll(async () => (await stored(page)).length).toBe(1);
		await menuOf(page, 'Episode ep').click();
		await page.getByTestId('opt-download').click();
		await expect(page.getByTestId('toast')).toHaveText('Offline download removed.');
		await expect(page.getByTestId('lesson-options')).toHaveCount(0);
		expect(await stored(page)).toEqual([]);
		expect(await manifest(page)).toEqual([]);
		const writes = (await fake(page)).playlistWrites;
		expect(writes.map((w: { op: string }) => w.op)).toEqual(['downloads', 'remove']);
		expect(writes[1]).toMatchObject({ playlistId: 'downloads_fr', lessonId: 'ep' });
		await menuOf(page, 'Episode ep').click();
		await expect(page.getByTestId('opt-download')).toHaveText('Download');
	});

	test('Background keeps the download going: the Library card shows it, Pause and Resume work, it disappears when done', async ({ page }) => {
		await seedFake(page, signedIn({ ep: audio('ep', { videoUrl: `${MEDIA}/slow.wav?k=a2` }) }));
		await page.goto('/library');
		await expect(page.getByTestId('active-downloads')).toHaveCount(0);
		await menuOf(page, 'Episode ep').click();
		await page.getByTestId('opt-download').click();
		await expect(page.getByTestId('download-progress')).toHaveAttribute('aria-valuenow', /\d+/);
		await page.getByTestId('download-background').click();
		await expect(page.getByTestId('toast')).toHaveText('Download continues in the background and is in Downloads.');
		const card = page.getByTestId('active-downloads');
		await expect(card).toBeVisible();
		await expect(page.getByTestId('active-downloads-count')).toHaveText('1 downloads active');
		await expect(card).toContainText('1 downloading');
		await expect(page.getByTestId('active-downloads-progress')).toHaveAttribute('aria-valuenow', /\d+/);
		await page.getByTestId('active-downloads-toggle').click();
		await expect(page.getByTestId('active-download')).toContainText('Episode ep');
		await axe(page);
		await page.getByRole('button', { name: 'Pause' }).click();
		await expect(card).toContainText('1 paused');
		await expect(page.getByTestId('active-download')).toHaveAttribute('data-state', 'paused');
		await page.getByRole('button', { name: 'Resume' }).click(); // a paused download starts over (Flutter Web reads the whole file again)
		await expect(card).toContainText('downloading');
		await release(page, 'a2');
		await expect(card).toHaveCount(0);
		await expect.poll(async () => (await stored(page)).length).toBe(1);
	});

	test('a host that does not allow cross-origin reads, and a missing file, end in Flutter\'s failure state; Retry starts again', async ({ page }) => {
		await seedFake(page, signedIn({ blocked: audio('blocked', { videoUrl: `${MEDIA}/nocors.wav` }), gone: audio('gone', { videoUrl: `${MEDIA}/gone.mp3` }) }));
		await page.goto('/library');
		await menuOf(page, 'Episode blocked').click();
		await page.getByTestId('opt-download').click();
		const dlg = page.getByTestId('lesson-options');
		await expect(dlg.getByRole('heading')).toHaveText('Download failed');
		await expect(page.getByTestId('download-error')).toHaveText('The network transfer failed. You can retry it.');
		await expect(page.getByTestId('download-retry')).toBeVisible();
		await axe(page);
		await page.getByTestId('download-cancel').click();
		await expect(dlg).toHaveCount(0);
		await menuOf(page, 'Episode gone').click();
		await page.getByTestId('opt-download').click();
		await expect(page.getByTestId('download-error')).toHaveText('The publisher audio is unavailable.');
		await page.getByTestId('download-retry').click();
		await expect(dlg.getByRole('heading')).toHaveText('Download failed');
		expect(await stored(page)).toEqual([]);
	});

	test('Escape closes the progress dialog as Background; the manager opens from it and focus returns to the menu button', async ({ page }) => {
		await seedFake(page, signedIn({ ep: audio('ep', { videoUrl: `${MEDIA}/slow.wav?k=a3` }) }));
		await page.goto('/library');
		await menuOf(page, 'Episode ep').click();
		await page.getByTestId('opt-download').click();
		await page.getByTestId('download-manager').click();
		await expect(page.getByTestId('lesson-options').getByRole('heading')).toHaveText('Offline downloads');
		await expect(page.getByTestId('manager-task')).toHaveCount(1);
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('lesson-options')).toHaveCount(0);
		await expect(menuOf(page, 'Episode ep')).toBeFocused();
		await expect(page.getByTestId('active-downloads')).toBeVisible();
		await release(page, 'a3');
		await expect(page.getByTestId('active-downloads')).toHaveCount(0);
	});

	test('the download manager: storage used, tasks, rules saved under Flutter\'s preference key, keyboard and axe', async ({ page }) => {
		await seedFake(page, signedIn({ ep: audio('ep'), ep2: audio('ep2', { videoUrl: `${MEDIA}/test.wav?n=2` }) }));
		await page.goto('/library');
		await page.getByTestId('download-manager-button').focus();
		await page.keyboard.press('Enter');
		const sheet = page.getByTestId('download-manager-sheet');
		await expect(sheet.getByRole('heading', { name: 'Offline downloads' })).toBeVisible();
		await expect(page.getByTestId('manager-usage')).toHaveText('0 B used of 2.0 GB');
		await expect(page.getByTestId('manager-empty')).toHaveText('No offline audio has been requested yet.');
		await axe(page);
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('download-manager-button')).toBeFocused();

		for (const t of ['Episode ep', 'Episode ep2']) {
			await menuOf(page, t).click();
			await page.getByTestId('opt-download').click();
			await expect(page.getByTestId('toast')).toContainText('Audio downloaded');
			await expect(page.getByTestId('lesson-options')).toHaveCount(0);
		}
		await page.getByTestId('download-manager-button').click();
		await expect(page.getByTestId('manager-task')).toHaveCount(2);
		await expect(page.getByTestId('manager-task').first()).toContainText('Available offline');
		await expect(page.getByTestId('manager-usage')).toHaveText('125.1 KB used of 2.0 GB');
		const progress = page.getByTestId('manager-limit');
		await progress.focus();
		for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft'); // 2.0 GB to 0.5 GB
		await expect(sheet).toContainText('Storage limit: 512.0 MB');
		await page.getByTestId('manager-cleanup').uncheck();
		await page.getByTestId('manager-concurrent').selectOption('3');
		await page.getByTestId('manager-save').click();
		await expect(page.getByTestId('toast')).toHaveText('Download settings saved.');
		const saved = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('flutter.offline_audio_settings_v2') as string)));
		expect(saved).toMatchObject({ automaticCleanup: false, maxConcurrentDownloads: 3, storageLimitBytes: 512 * 1024 * 1024, maxRetries: 3, wifiOnly: false });
		await page.getByTestId('task-remove').first().click();
		await expect(page.getByTestId('manager-task')).toHaveCount(1);
		await expect(page.getByTestId('manager-usage')).toHaveText('62.5 KB used of 512.0 MB');
		expect((await stored(page)).length).toBe(1);
	});

	test('downloads made by Flutter Web (same database and manifest) are listed and can be removed', async ({ page }) => {
		await page.addInitScript(() => {
			if (sessionStorage.getItem('__flutter_seeded')) return;
			sessionStorage.setItem('__flutter_seeded', '1');
			const lesson = { id: 'old', userId: 'system_podcast', title: 'From Flutter', language: 'fr', type: 'audio', videoUrl: 'http://localhost:4390/media/test.wav', source: 'podcast_rss', metadata: { episodeGuid: 'guid-1' }, imageUrl: null, content: '', sentences: [], transcript: [] };
			localStorage.setItem('flutter.offline_audio_web_manifest_v1', JSON.stringify(JSON.stringify([
				{ lesson, state: 'completed', receivedBytes: 5, totalBytes: 5, retryCount: 0, updatedAt: '2026-03-01T00:00:00.000Z', error: null },
				{ lesson: { ...lesson, id: 'half', title: 'Half way', metadata: {} }, state: 'downloading', receivedBytes: 10, totalBytes: 100, retryCount: 0, updatedAt: '2026-03-02T00:00:00.000Z', error: null }
			])));
			const open = indexedDB.open('fluly_offline_audio_v1', 1);
			open.onupgradeneeded = () => open.result.createObjectStore('audio');
			open.onsuccess = () => open.result.transaction('audio', 'readwrite').objectStore('audio').put(new Blob([new Uint8Array(2048)], { type: 'audio/mpeg' }), 'guid-1');
		});
		await seedFake(page, signedIn({}));
		await page.goto('/library');
		await expect(page.getByTestId('active-downloads')).toContainText('1 paused'); // "half" was running when Flutter closed
		await page.getByTestId('download-manager-button').click();
		const tasks = page.getByTestId('manager-task');
		await expect(tasks).toHaveCount(2);
		await expect(tasks.filter({ hasText: 'From Flutter' })).toContainText('Available offline');
		await expect(tasks.filter({ hasText: 'Half way' })).toHaveAttribute('data-state', 'paused');
		await expect(page.getByTestId('manager-usage')).toHaveText('2.0 KB used of 2.0 GB');
		await tasks.filter({ hasText: 'From Flutter' }).getByTestId('task-remove').click();
		await expect(tasks).toHaveCount(1);
		expect(await stored(page)).toEqual([]);
	});

	test('bulk download queues podcasts into Downloads and into a new playlist', async ({ page }) => {
		const eps = ['pod1', 'pod2', 'pod3'];
		const card = (id: string, i: number) => ({ id, title: `Cast ${id}`, language: 'fr', type: 'audio', owner: 'system_podcast', imageUrl: null, difficulty: 'A1', genre: 'general', seriesId: i === 1 ? 'show' : 'other', seriesTitle: 'The Show', seriesIndex: null, tags: [], durationSeconds: 60, createdAt: `2026-01-0${i}T00:00:00Z`, createdAtKind: 'string', mediaKind: 'audio' });
		await page.route('**/catalog/cards/fr/manifest.json', (r) => r.fulfill({ json: { language: 'fr', total: 3, pageSize: 50, sections: { audio: { count: 3, pages: 1 } } } }));
		await page.route('**/catalog/cards/fr/audio/1.json', (r) => r.fulfill({ json: eps.map((id, i) => card(id, i + 1)) }));
		for (const id of eps)
			await page.route(`**/catalog/lessons/${id}.json`, (r) => r.fulfill({ json: { id, title: `Cast ${id}`, language: 'fr', type: 'audio', mediaUrl: `${MEDIA}/test.wav?e=${id}`, mediaKind: 'audio', imageUrl: null, seriesTitle: 'The Show', chunks: [] } }));
		await seedFake(page, signedIn({ seed: audio('seed') }, { playlistDocs: { 'u1/pl1': { name: 'Trip', language: 'fr', lessonIds: [] } }, playlists: {} }));
		await page.goto('/library');
		await menuOf(page, 'Episode seed').click();
		await page.getByTestId('opt-bulk').click();
		const dlg = page.getByTestId('lesson-options');
		await expect(dlg.getByRole('heading')).toHaveText('Bulk download podcasts');
		await expect(page.getByTestId('bulk-available')).toHaveText('4 downloadable episodes are available. Episodes from The Show are queued first.');
		await expect(page.getByTestId('bulk-count')).toHaveText('4');
		await page.getByTestId('bulk-slider').focus();
		await page.keyboard.press('ArrowLeft');
		await expect(page.getByTestId('bulk-count')).toHaveText('3');
		await expect(page.getByTestId('bulk-destination').locator('option')).toHaveText(['Downloads (default)', 'Trip', 'Create new playlist...']);
		await axe(page);
		await page.getByTestId('bulk-start').click();
		await expect(page.getByTestId('bulk-progress')).toHaveAttribute('role', 'progressbar');
		await expect(page.getByTestId('bulk-done')).toHaveText('Done');
		await expect(page.getByTestId('bulk-summary')).toHaveText('3 of 3 downloaded.');
		await expect(page.getByTestId('bulk-episode')).toHaveCount(3);
		await page.getByTestId('bulk-done').click();
		await expect(page.getByTestId('toast')).toHaveText('3 podcasts queued in Downloads.');
		let writes = (await fake(page)).playlistWrites;
		expect(writes).toHaveLength(1);
		expect(writes[0]).toMatchObject({ op: 'downloads', playlistId: 'downloads_fr', lessonIds: ['seed', 'pod1', 'pod3'] }); // seed, its show (pod1), then the newest (pod3)
		expect((await stored(page)).map((f) => f.key).sort()).toEqual(['pod1', 'pod3', 'seed']);

		// the rest go into a new playlist; the downloaded ones are not offered again
		await menuOf(page, 'Episode seed').click();
		await page.getByTestId('opt-bulk').click();
		await expect(page.getByTestId('bulk-available')).toContainText('1 downloadable episodes are available.');
		await page.getByTestId('bulk-destination').selectOption({ label: 'Create new playlist...' });
		await expect(page.getByTestId('bulk-start')).toBeDisabled();
		await page.getByTestId('bulk-new-name').fill('Commute');
		await page.getByTestId('bulk-start').click();
		await expect(page.getByTestId('bulk-summary')).toHaveText('1 of 1 downloaded.');
		await page.getByTestId('bulk-done').click();
		await expect(page.getByTestId('toast')).toHaveText('1 podcasts queued in Commute.');
		writes = (await fake(page)).playlistWrites;
		expect(writes[1]).toMatchObject({ op: 'create', name: 'Commute', lessonIds: ['pod2'] });
		await expect(page.getByTestId('playlists')).toContainText('Commute');
	});

	test('the lesson page plays a downloaded episode from IndexedDB with the host unreachable', async ({ page, context }) => {
		await page.addInitScript(() => {
			(window as any).__played = [];
			const play = HTMLMediaElement.prototype.play;
			HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
				(window as any).__played.push(this.src);
				return play.call(this);
			};
		});
		await seedFake(page, signedIn({ fs_pod_vocab: audio('fs_pod_vocab', { title: 'Vocabulary Podcast' }) }));
		await page.goto('/library');
		await menuOf(page, 'Vocabulary Podcast').click();
		await page.getByTestId('opt-download').click();
		await expect(page.getByTestId('toast')).toContainText('Audio downloaded');
		await expect.poll(async () => (await stored(page)).length).toBe(1);

		await page.route('**/media/test.wav*', (r) => r.abort());
		// No service worker in this test: the app's own scripts still reach the page while the browser is offline (served by the test runner).
		await page.route('**/_app/immutable/**', async (r) => r.fulfill({ response: await page.request.fetch(r.request()) }));
		await page.getByRole('link', { name: /Vocabulary Podcast/ }).first().click();
		await expect(page.getByTestId('lesson-bar')).toBeVisible({ timeout: 25_000 });
		await context.setOffline(true);
		await page.getByTestId('play').click();
		await expect(page.getByTestId('play')).toHaveAccessibleName('Pause');
		const played = await page.evaluate(() => (window as any).__played as string[]);
		expect(played.at(-1)).toMatch(/^blob:/);
		await context.setOffline(false);
	});
});
