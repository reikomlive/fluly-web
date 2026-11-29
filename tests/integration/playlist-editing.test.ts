// PlaylistContentSheet writes (replacePlaylistLessonOrder, removeLessonFromPlaylist) under the real firestore.rules.
import { describe, expect, it } from 'vitest';
import { adminGet, adminSet, backend, signedInUser } from './helpers';

describe('playlist editing writes', () => {
	it('replaces the order (trimmed, de-duplicated by the caller) and removes one id, touching updatedAt only otherwise', async () => {
		const b = await backend();
		const { uid } = await signedInUser('plw');
		await adminSet(`users/${uid}/playlists/p1`, { name: 'Morning', language: 'es', kind: 'custom', lessonIds: ['a', 'b', 'c'], updatedAt: new Date('2026-02-02T00:00:00Z') });
		await b.replacePlaylistLessonOrder(uid, 'p1', ['c', 'a', 'b']);
		let doc = await adminGet(`users/${uid}/playlists/p1`);
		expect(doc).toMatchObject({ name: 'Morning', language: 'es', kind: 'custom', lessonIds: ['c', 'a', 'b'] });
		expect(Number((doc?.updatedAt as { seconds: number }).seconds)).toBeGreaterThan(Date.parse('2026-02-03T00:00:00Z') / 1000);
		await b.removeLessonFromPlaylist(uid, 'p1', 'a');
		doc = await adminGet(`users/${uid}/playlists/p1`);
		expect(doc?.lessonIds).toEqual(['c', 'b']);
		await b.removeLessonFromPlaylist(uid, 'p1', 'zzz');
		expect((await adminGet(`users/${uid}/playlists/p1`))?.lessonIds).toEqual(['c', 'b']);
	});

	it('rejects when the playlist does not exist (update, not set)', async () => {
		const b = await backend();
		const { uid } = await signedInUser('plw2');
		await expect(b.replacePlaylistLessonOrder(uid, 'nope', ['a'])).rejects.toBeTruthy();
		await expect(b.removeLessonFromPlaylist(uid, 'nope', 'a')).rejects.toBeTruthy();
		expect(await adminGet(`users/${uid}/playlists/nope`)).toBeNull();
	});

	it('another person cannot edit this playlist', async () => {
		const b = await backend();
		const { uid } = await signedInUser('plw3');
		await adminSet(`users/${uid}/playlists/p1`, { name: 'Mine', lessonIds: ['a', 'b'], updatedAt: new Date('2026-02-02T00:00:00Z') });
		await signedInUser('plw4');
		await expect(b.replacePlaylistLessonOrder(uid, 'p1', ['b', 'a'])).rejects.toBeTruthy();
		await expect(b.removeLessonFromPlaylist(uid, 'p1', 'a')).rejects.toBeTruthy();
		expect((await adminGet(`users/${uid}/playlists/p1`))?.lessonIds).toEqual(['a', 'b']);
	});
});
