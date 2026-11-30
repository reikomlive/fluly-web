// The Library's writes under the real firestore.rules: playlist rename and delete, and (below) the lesson options menu and import.
import { describe, expect, it } from 'vitest';
import { adminGet, adminSet, backend, denied, signedInUser } from './helpers';

const pl = (extra: Record<string, unknown> = {}) => ({ name: 'Morning', language: 'fr', kind: 'custom', lessonIds: ['a', 'b'], updatedAt: new Date('2026-02-02T00:00:00Z'), ...extra });

describe('playlist rename and delete (library_screen.dart)', () => {
	it('rename updates only the name', async () => {
		const b = await backend();
		const { uid } = await signedInUser('pr1');
		await adminSet(`users/${uid}/playlists/p1`, pl());
		await b.renamePlaylist(uid, 'p1', 'Breakfast');
		expect(await adminGet(`users/${uid}/playlists/p1`)).toMatchObject({ name: 'Breakfast', language: 'fr', lessonIds: ['a', 'b'] });
	});

	it('rename rejects for a playlist that does not exist (update, not set)', async () => {
		const b = await backend();
		const { uid } = await signedInUser('pr2');
		await expect(b.renamePlaylist(uid, 'nope', 'x')).rejects.toBeTruthy();
		expect(await adminGet(`users/${uid}/playlists/nope`)).toBeNull();
	});

	it('delete removes the playlist and leaves the lessons alone', async () => {
		const b = await backend();
		const { uid } = await signedInUser('pr3');
		await adminSet(`users/${uid}/playlists/p1`, pl());
		await adminSet('lessons/a', { id: 'a', userId: uid, title: 'A', language: 'fr' });
		await b.deletePlaylist(uid, 'p1');
		expect(await adminGet(`users/${uid}/playlists/p1`)).toBeNull();
		expect((await adminGet('lessons/a'))?.title).toBe('A');
	});

	it('another person can neither rename nor delete it', async () => {
		const b = await backend();
		const { uid } = await signedInUser('pr4');
		await adminSet(`users/${uid}/playlists/p1`, pl());
		await signedInUser('pr5');
		expect(await denied(b.renamePlaylist(uid, 'p1', 'mine now'))).toBe('permission-denied');
		expect(await denied(b.deletePlaylist(uid, 'p1'))).toBe('permission-denied');
		expect(await adminGet(`users/${uid}/playlists/p1`)).toMatchObject({ name: 'Morning' });
	});

	it('watchPlaylists streams this language\'s playlists, newest update first, with the lesson ids', async () => {
		const b = await backend();
		const { uid } = await signedInUser('pr6');
		await adminSet(`users/${uid}/playlists/old`, pl({ name: 'Old', updatedAt: new Date('2026-01-01T00:00:00Z') }));
		await adminSet(`users/${uid}/playlists/new`, pl({ name: 'New', lessonIds: ['x'], thumbnailUrl: 'https://img/x.jpg', updatedAt: new Date('2026-03-01T00:00:00Z') }));
		await adminSet(`users/${uid}/playlists/es`, pl({ name: 'Espanol', language: 'es' }));
		const list = await new Promise<Awaited<ReturnType<typeof b.listPlaylists>>>((resolve, reject) => {
			const off = b.watchPlaylists(uid, 'fr', (l) => (queueMicrotask(off), resolve(l as never)), reject);
		});
		expect(list.map((p) => (p as { name: string }).name)).toEqual(['New', 'Old']);
		expect(list[0]).toMatchObject({ id: 'new', lessonIds: ['x'], thumbnailUrl: 'https://img/x.jpg' });
	});
});
