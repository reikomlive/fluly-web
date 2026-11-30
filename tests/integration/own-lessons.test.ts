// My Library reads and the lesson writes behind the options menu and the import dialog, under the real firestore.rules.
import { describe, expect, it } from 'vitest';
import { adminGet, adminSet, backend, signedInUser } from './helpers';

const lesson = (uid: string, id: string, extra: Record<string, unknown> = {}) => ({ id, userId: uid, title: `T ${id}`, language: 'fr', type: 'text', isFavorite: false, isPublic: false, createdAt: new Date(), ...extra }) as never;

describe('listOwnLessons (LessonService.getLessons)', () => {
	it('returns the caller\'s lessons of one language, newest first, and no one else\'s', async () => {
		const b = await backend();
		const { uid } = await signedInUser('own1');
		await adminSet('lessons/o1', lesson(uid, 'o1', { createdAt: new Date('2026-01-01T00:00:00Z') }));
		await adminSet('lessons/o2', lesson(uid, 'o2', { createdAt: new Date('2026-02-01T00:00:00Z') }));
		await adminSet('lessons/o3', lesson(uid, 'o3', { language: 'es' }));
		await adminSet('lessons/o4', lesson('someone-else', 'o4'));
		const docs = await b.listOwnLessons(uid, 'fr');
		expect(docs.map((d) => d.id)).toEqual(['o2', 'o1']);
		expect(docs[0].data).toMatchObject({ title: 'T o2', userId: uid });
	});

	it('lists nothing when there are no lessons', async () => {
		const b = await backend();
		const { uid } = await signedInUser('own2');
		expect(await b.listOwnLessons(uid, 'fr')).toEqual([]);
	});
});

describe('saveGeneratedLesson (the web AI story) shows up in the list', () => {
	it('writes lessons/{id} with the caller as userId and listOwnLessons finds it', async () => {
		const b = await backend();
		const { uid } = await signedInUser('own3');
		await b.saveGeneratedLesson({ id: 'story1', userId: uid, title: 'S', language: 'fr', type: 'ai_story', createdAt: new Date().toISOString(), isFavorite: false });
		expect((await adminGet('lessons/story1'))?.userId).toBe(uid);
		expect((await b.listOwnLessons(uid, 'fr')).map((d) => d.id)).toContain('story1');
	});
});
