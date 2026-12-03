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

const mine = (uid: string, id: string, extra: Record<string, unknown> = {}) => ({ id, userId: uid, title: `T ${id}`, language: 'fr', type: 'text', isFavorite: false, isPublic: false, createdAt: new Date(), ...extra }) as never;

describe('lesson options menu writes (lesson_card_utils.dart)', () => {
	it('the owner can favourite, unfavourite, publish and unpublish; nothing else on the document changes', async () => {
		const b = await backend();
		const { uid } = await signedInUser('lo1');
		await adminSet('lessons/l1', mine(uid, 'l1', { content: 'Bonjour.' }));
		await b.updateLessonFlags('l1', { isFavorite: true });
		expect(await adminGet('lessons/l1')).toMatchObject({ isFavorite: true, isPublic: false, content: 'Bonjour.', userId: uid });
		await b.updateLessonFlags('l1', { isPublic: true });
		await b.updateLessonFlags('l1', { isFavorite: false });
		expect(await adminGet('lessons/l1')).toMatchObject({ isFavorite: false, isPublic: true, content: 'Bonjour.', userId: uid });
		await b.updateLessonFlags('l1', { isPublic: false });
		expect((await adminGet('lessons/l1'))?.isPublic).toBe(false);
	});

	it('somebody else cannot change the flags of a lesson, public or not', async () => {
		const b = await backend();
		const { uid } = await signedInUser('lo2');
		await adminSet('lessons/l2', mine(uid, 'l2', { isPublic: true }));
		await signedInUser('lo3');
		expect(await denied(b.updateLessonFlags('l2', { isFavorite: true }))).toBe('permission-denied');
		expect(await denied(b.updateLessonFlags('l2', { isPublic: false }))).toBe('permission-denied');
		expect(await adminGet('lessons/l2')).toMatchObject({ isFavorite: false, isPublic: true });
	});

	it('the owner can delete a lesson and nobody else can', async () => {
		const b = await backend();
		const { uid } = await signedInUser('lo4');
		await adminSet('lessons/l3', mine(uid, 'l3'));
		await adminSet('lessons/l4', mine(uid, 'l4'));
		await signedInUser('lo5');
		expect(await denied(b.deleteLesson('l3'))).toBe('permission-denied');
		expect(await adminGet('lessons/l3')).not.toBeNull();
		const me = await signedInUser('lo6');
		await adminSet('lessons/l5', mine(me.uid, 'l5'));
		await b.deleteLesson('l5');
		expect(await adminGet('lessons/l5')).toBeNull();
		expect(await adminGet('lessons/l4')).not.toBeNull();
	});

	it('Add to playlist: arrayUnion keeps the other ids, does not duplicate, sets the thumbnail and bumps updatedAt', async () => {
		const b = await backend();
		const { uid } = await signedInUser('lo7');
		await adminSet(`users/${uid}/playlists/p1`, pl({ lessonIds: ['a'] }));
		await b.addLessonToPlaylist(uid, 'p1', { id: 'b', imageUrl: 'https://img/b.jpg' });
		await b.addLessonToPlaylist(uid, 'p1', { id: 'b', imageUrl: null });
		const doc = await adminGet(`users/${uid}/playlists/p1`);
		expect(doc).toMatchObject({ name: 'Morning', language: 'fr', lessonIds: ['a', 'b'], thumbnailUrl: '' });
		expect(Number((doc?.updatedAt as { seconds: number }).seconds)).toBeGreaterThan(Date.parse('2026-02-03T00:00:00Z') / 1000);
	});

	it('Add to playlist is refused for somebody else\'s playlist', async () => {
		const b = await backend();
		const { uid } = await signedInUser('lo8');
		await adminSet(`users/${uid}/playlists/p1`, pl());
		await signedInUser('lo9');
		expect(await denied(b.addLessonToPlaylist(uid, 'p1', { id: 'z', imageUrl: null }))).toBe('permission-denied');
		expect((await adminGet(`users/${uid}/playlists/p1`))?.lessonIds).toEqual(['a', 'b']);
	});

	it('Create playlist writes id, name, language, both times, the lesson and the thumbnail', async () => {
		const b = await backend();
		const { uid } = await signedInUser('lo10');
		const id = await b.createPlaylistWithLesson(uid, '  Weekend  ', { id: 'x1', language: 'es', imageUrl: 'https://img/x.jpg' });
		const doc = await adminGet(`users/${uid}/playlists/${id}`);
		expect(doc).toMatchObject({ id, name: 'Weekend', language: 'es', lessonIds: ['x1'], thumbnailUrl: 'https://img/x.jpg' });
		expect(doc?.createdAt).toBeTruthy();
		expect(doc?.updatedAt).toBeTruthy();
	});

	it('Save & Copy writes a private favourite copy owned by the caller, naming the original author, and does not copy twice', async () => {
		const b = await backend();
		const { uid } = await signedInUser('lo11');
		const original = { id: 'orig', userId: 'author1', title: 'Shared', language: 'fr', type: 'text', content: 'Bonjour.', isPublic: true };
		expect(await b.saveLessonToLibrary(original, uid, { favorite: true })).toBe(true);
		expect(await b.saveLessonToLibrary(original, uid, { favorite: true })).toBe(false);
		const copies = await b.listOwnLessons(uid, 'fr');
		expect(copies).toHaveLength(1);
		expect(copies[0].data).toMatchObject({ userId: uid, originalAuthorId: 'author1', isFavorite: true, isPublic: false, isLocal: false, title: 'Shared', content: 'Bonjour.' });
		expect(copies[0].id).not.toBe('orig');
	});
});
