import { describe, expect, it } from 'vitest';
import {
	DEFAULT_SETTINGS, GB, allowsOfflineDownload, bulkCandidates, bulkProgress, contentTypeFor, defaultBulkCount, dialogTitle, downloadId, downloadsPlaylistDoc,
	downloadsPlaylistId, formatBytes, friendlyError, menuLabel, overallProgress, parseManifest, parseSettings, planCleanup, progressOf, recoveredState, toManifest,
	type DownloadLesson, type DownloadSnapshot
} from '../../src/lib/domain/downloads';
import { menuEntries } from '../../src/lib/domain/lesson-actions';

const lesson = (over: Partial<DownloadLesson> = {}): DownloadLesson => ({
	id: 'ep1', title: 'Episode 1', language: 'es', imageUrl: 'https://img/1.jpg', videoUrl: 'https://cdn.example/ep1.mp3', type: 'audio', userId: 'system_podcast', source: 'podcast_rss',
	metadata: {}, seriesId: 'show', seriesTitle: 'The Show', createdAt: '2026-01-01T00:00:00Z', ...over
});
const snap = (over: Partial<DownloadSnapshot> = {}): DownloadSnapshot => ({ id: 'a', lessonId: 'a', title: 'A', state: 'downloading', receivedBytes: 0, totalBytes: 0, retryCount: 0, updatedAt: '2026-01-01T00:00:00Z', error: null, ...over });

describe('download ids and rights', () => {
	it('the id is the canonical id, then the episode guid, then the lesson id', () => {
		expect(downloadId(lesson({ metadata: { canonicalId: 'c1', episodeGuid: 'g1' } }))).toBe('c1');
		expect(downloadId(lesson({ metadata: { episodeGuid: 'g1' } }))).toBe('g1');
		expect(downloadId(lesson({ metadata: { canonicalId: '' } }))).toBe('ep1');
	});
	it('direct audio of a podcast, LibriVox or an explicit right may be saved; YouTube, video and unknown sources may not', () => {
		expect(allowsOfflineDownload(lesson())).toBe(true);
		expect(allowsOfflineDownload(lesson({ userId: 'u', source: 'system', metadata: {} }))).toBe(false);
		expect(allowsOfflineDownload(lesson({ userId: 'system_librivox', source: 'system' }))).toBe(true);
		expect(allowsOfflineDownload(lesson({ userId: 'u', source: 'LibriVox' }))).toBe(true);
		expect(allowsOfflineDownload(lesson({ userId: 'u', source: 'x', metadata: { downloadRights: 'public_domain' } }))).toBe(true);
		expect(allowsOfflineDownload(lesson({ userId: 'u', source: 'x', metadata: { downloadPolicy: 'user_requested_direct' } }))).toBe(true);
		expect(allowsOfflineDownload(lesson({ videoUrl: 'https://www.youtube.com/watch?v=x' }))).toBe(false);
		expect(allowsOfflineDownload(lesson({ type: 'video' }))).toBe(false);
		expect(allowsOfflineDownload(lesson({ videoUrl: 'blob:abc' }))).toBe(false);
	});
});

describe('progress math', () => {
	it('is null without a total and clamped with one', () => {
		expect(progressOf({ receivedBytes: 10, totalBytes: 0 })).toBeNull();
		expect(progressOf({ receivedBytes: 50, totalBytes: 200 })).toBe(0.25);
		expect(progressOf({ receivedBytes: 500, totalBytes: 200 })).toBe(1);
	});
	it('the overall bar sums received over the known totals', () => {
		expect(overallProgress([{ receivedBytes: 50, totalBytes: 100 }, { receivedBytes: 50, totalBytes: 300 }])).toEqual({ received: 100, total: 400, ratio: 0.25 });
		expect(overallProgress([{ receivedBytes: 5, totalBytes: 0 }]).ratio).toBeNull();
	});
	it('a bulk download counts finished episodes as 1, running ones by fraction and unqueued ones as done', () => {
		expect(bulkProgress([], 0)).toBe(0);
		const list = [snap({ state: 'completed' }), snap({ state: 'downloading', receivedBytes: 50, totalBytes: 100 }), snap({ state: 'queued' })];
		expect(bulkProgress(list, 4, 0)).toBeCloseTo(1.5 / 4);
		expect(bulkProgress(list, 4, 1)).toBeCloseTo(2.5 / 4);
		expect(bulkProgress(list, 2, 0)).toBe(0.75);
	});
	it('the default count is up to five', () => {
		expect([0, 1, 5, 9].map(defaultBulkCount)).toEqual([0, 1, 5, 5]);
	});
	it('sizes read like Flutter', () => {
		expect([512, 2048, 5 * 1024 * 1024, 3 * GB].map(formatBytes)).toEqual(['512 B', '2.0 KB', '5.0 MB', '3.0 GB']);
	});
});

describe('settings', () => {
	it('start from Flutter defaults and clamp every field', () => {
		expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
		expect(parseSettings({ maxConcurrentDownloads: 9, storageLimitBytes: 1, automaticCleanup: false, maxRetries: 99, wifiOnly: true })).toEqual({
			maxConcurrentDownloads: 4, storageLimitBytes: 256 * 1024 * 1024, automaticCleanup: false, maxRetries: 5, wifiOnly: true
		});
		expect(parseSettings({ storageLimitBytes: 99 * GB }).storageLimitBytes).toBe(20 * GB);
	});
});

describe('automatic cleanup', () => {
	const f = (id: string, mb: number, day: number) => ({ id, size: mb * 1024 * 1024, updatedAt: `2026-01-${String(day).padStart(2, '0')}T00:00:00Z` });
	const limit = 1000 * 1024 * 1024;
	it('does nothing while the files fit', () => {
		expect(planCleanup([f('a', 400, 1), f('b', 500, 2)], limit)).toEqual([]);
	});
	it('removes the oldest first until 85 percent of the limit is reached', () => {
		const files = [f('new', 400, 3), f('old', 300, 1), f('mid', 400, 2)];
		// 1100 MB > 1000 MB: removing "old" leaves 800 MB, under the 850 MB target
		expect(planCleanup(files, limit)).toEqual(['old']);
		expect(planCleanup([f('new', 500, 3), f('old', 300, 1), f('mid', 400, 2)], limit)).toEqual(['old', 'mid']);
	});
	it('never removes the file being downloaded and leaves room for the next one', () => {
		const files = [f('old', 300, 1), f('keep', 600, 2)];
		expect(planCleanup(files, limit, 200 * 1024 * 1024, 'old')).toEqual(['keep']);
		expect(planCleanup(files, limit, 200 * 1024 * 1024)).toEqual(['old']);
	});
	it('may remove everything else when the new file alone needs the limit', () => {
		expect(planCleanup([f('a', 100, 1), f('b', 100, 2)], limit, limit)).toEqual(['a', 'b']);
	});
});

describe('bulk candidates', () => {
	const ep = (id: string, over: Partial<DownloadLesson> = {}) => lesson({ id, title: id, ...over });
	it('puts the seed first, then its show, then the newest; skips non podcasts, explicit and dead episodes and duplicates', () => {
		const seed = ep('seed', { seriesId: 's1', createdAt: '2026-01-01T00:00:00Z' });
		const out = bulkCandidates(seed, [
			ep('other-new', { seriesId: 's2', createdAt: '2026-05-01T00:00:00Z' }),
			ep('same-old', { seriesId: 's1', createdAt: '2025-01-01T00:00:00Z' }),
			ep('other-old', { seriesId: 's2', createdAt: '2025-06-01T00:00:00Z' }),
			ep('explicit', { metadata: { explicitRating: 'explicit' } }),
			ep('dead', { metadata: { validation: { deadLinkStatus: 'dead' } } }),
			ep('dup', { metadata: { canonicalId: 'seed' } }),
			ep('plain', { userId: 'u', source: 'x' })
		]);
		expect(out.map((e) => e.id)).toEqual(['seed', 'same-old', 'other-new', 'other-old']);
	});
	it('catalog cards without a media URL are kept', () => {
		expect(bulkCandidates(ep('seed'), [ep('light', { videoUrl: null })]).map((e) => e.id)).toEqual(['seed', 'light']);
	});
});

describe('the Downloads playlist', () => {
	it('the id is downloads_ plus the safe language code', () => {
		expect(downloadsPlaylistId('es')).toBe('downloads_es');
		expect(downloadsPlaylistId(' PT-BR ')).toBe('downloads_pt-br');
		expect(downloadsPlaylistId('zh Hans/x')).toBe('downloads_zh_hans_x');
	});
	it('the document is the one Flutter merges: id, name, language, kind and the first thumbnail', () => {
		expect(downloadsPlaylistDoc('es', [{ id: 'a', imageUrl: 'https://i/a.jpg' }, { id: 'b', imageUrl: null }, { id: 'a', imageUrl: null }, { id: '', imageUrl: null }])).toEqual({
			id: 'downloads_es', name: 'Downloads', language: 'es', kind: 'downloads', lessonIds: ['a', 'b'], thumbnailUrl: 'https://i/a.jpg'
		});
		expect(downloadsPlaylistDoc('es', [{ id: 'a', imageUrl: null }]).thumbnailUrl).toBe('');
	});
});

describe('messages and labels', () => {
	it('HTTP statuses and failed transfers read like Flutter', () => {
		expect(friendlyError({ status: 404 })).toBe('The publisher removed this audio.');
		expect(friendlyError({ status: 410 })).toBe('The publisher removed this audio.');
		expect(friendlyError({ status: 403 })).toBe('The publisher blocked this download.');
		expect(friendlyError({ status: 500 })).toBe('The network transfer failed. You can retry it.');
		expect(friendlyError(new TypeError('Failed to fetch'))).toBe('The network transfer failed. You can retry it.');
		expect(friendlyError(new Error('The downloaded audio file is empty.'))).toBe('The downloaded audio file is empty.');
		expect(friendlyError(Object.assign(new Error('x'), { name: 'QuotaExceededError' }))).toBe('There is not enough free space in this browser.');
	});
	it('the menu label and the dialog title follow the task state', () => {
		expect(menuLabel(true, 'completed')).toBe('Remove download');
		expect(['paused', 'failed', 'waitingForWifi'].map((s) => menuLabel(false, s as never))).toEqual(['Resume download', 'Resume download', 'Resume download']);
		expect(['downloading', 'queued'].map((s) => menuLabel(false, s as never))).toEqual(['Manage download', 'Manage download']);
		expect(menuLabel(false, undefined)).toBe('Download');
		expect(dialogTitle('paused', false)).toBe('Download paused');
		expect(dialogTitle(undefined, true)).toBe('Downloading podcast');
		expect(dialogTitle('downloading', false)).toBe('Downloading audio');
	});
	it('the content type follows the file extension', () => {
		expect(['a.m4a', 'a.aac', 'a.ogg', 'a.opus', 'a.wav', 'a.flac', 'a.mp3', 'a'].map((n) => contentTypeFor(`https://h/${n}?x=1`))).toEqual([
			'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/ogg', 'audio/wav', 'audio/flac', 'audio/mpeg', 'audio/mpeg'
		]);
	});
});

describe('the manifest shared with Flutter Web', () => {
	it('round trips through the shape Flutter writes, with the text fields emptied', () => {
		const l = lesson({ metadata: { episodeGuid: 'g' } });
		const s = snap({ id: 'g', lessonId: 'ep1', state: 'completed', receivedBytes: 10, totalBytes: 10 });
		const written = JSON.stringify(toManifest([{ lesson: l, snapshot: s }]));
		const [back] = parseManifest(written);
		expect(back.lesson).toEqual(l);
		expect(back.state).toBe('completed');
		const raw = JSON.parse(written)[0];
		expect(Object.keys(raw)).toEqual(['lesson', 'state', 'receivedBytes', 'totalBytes', 'retryCount', 'updatedAt', 'error']);
		expect(raw.lesson).toMatchObject({ content: '', sentences: [], transcript: [], videoUrl: l.videoUrl, userId: 'system_podcast' });
	});
	it('ignores corrupt text and entries without a lesson id, and defaults an unknown state to paused', () => {
		expect(parseManifest(null)).toEqual([]);
		expect(parseManifest('{nope')).toEqual([]);
		expect(parseManifest('{"a":1}')).toEqual([]);
		const out = parseManifest(JSON.stringify([null, 3, { lesson: {} }, { lesson: { id: 'x', title: 'X' }, state: 'weird' }]));
		expect(out.map((e) => [e.lesson.id, e.state])).toEqual([['x', 'paused']]);
	});
	it('a reload keeps a stored file, pauses a running task and fails a finished task whose file is gone', () => {
		expect(recoveredState('downloading', true)).toBe('completed');
		expect(recoveredState('downloading', false)).toBe('paused');
		expect(recoveredState('queued', false)).toBe('paused');
		expect(recoveredState('completed', false)).toBe('failed');
		expect(recoveredState('failed', false)).toBe('failed');
	});
});

describe('the lesson menu', () => {
	const card = { owner: 'system_podcast', isFavorite: false, isPublic: false };
	it('lists Download and Bulk download after Publish and before Favorite, also for guests', () => {
		expect(menuEntries(card, 'u1', { label: 'Download', bulk: true }).map((e) => e.label)).toEqual(['Download', 'Bulk download', 'Save & Copy', 'Playlist', 'Share']);
		expect(menuEntries({ ...card, owner: 'u1' }, 'u1', { label: 'Remove download', bulk: false }).map((e) => e.label)).toEqual(['Publish', 'Remove download', 'Favorite', 'Playlist', 'Share', 'Delete']);
		expect(menuEntries(card, null, { label: 'Download', bulk: false }).map((e) => e.label)).toEqual(['Download', 'Share']);
		expect(menuEntries(card, 'u1').map((e) => e.label)).toEqual(['Save & Copy', 'Playlist', 'Share']);
	});
});
