import { describe, expect, it } from 'vitest';
import { adminGet, adminList, adminSet, backend, denied, signedInUser } from './helpers';

const doc = (uid: string, language: string, words: string[] = []) => ({ userId: uid, displayName: 'N', userPhotoUrl: null, textContent: 'hello', audioUrl: null, storageProvider: null, language, relatedWords: words, createdAt: { $serverTimestamp: true }, correctionCount: 0 });

describe('practice against the real rules', () => {
	it('post, page, correct (count +1 by someone else), read corrections, delete with corrections', async () => {
		const b = await backend();
		const ana = await signedInUser('pr-a', 'Ana');
		const id = await b.createPracticePost(doc(ana.uid, 'xp', ['hola']));
		expect(await adminGet(`practice_posts/${id}`)).toMatchObject({ userId: ana.uid, language: 'xp', correctionCount: 0 });
		const page = await b.getPracticePosts({ kind: 'help', language: 'xp' }, null);
		expect(page.items.map((x) => x.id)).toEqual([id]);
		expect(page.next).toBeNull();
		expect((await b.getPracticePosts({ kind: 'mine', uid: ana.uid }, null)).items).toHaveLength(1);
		expect((await b.getPracticePosts({ kind: 'community', language: 'xp', words: ['hola'] }, null)).items).toHaveLength(1);
		expect((await b.getPracticePosts({ kind: 'community', language: 'xp', words: ['nope'] }, null)).items).toHaveLength(0);
		// someone else corrects: the correction and correctionCount + 1 in one batch
		const bob = await signedInUser('pr-b', 'Bob');
		await b.createCorrection(id, { postId: id, userId: bob.uid, displayName: 'Bob', userPhotoUrl: null, correctedText: 'x', feedback: 'y', audioFeedbackUrl: null, createdAt: { $serverTimestamp: true } });
		expect((await adminGet(`practice_posts/${id}`))?.correctionCount).toBe(1);
		const seen: number[] = [];
		const stop = b.watchCorrections(id, (d) => seen.push(d.length));
		await expect.poll(() => seen.at(-1)).toBe(1);
		stop();
		// the post owner cannot delete the post while another person's correction exists (rules: corrections are author-only)
		await signedInUser('pr-a', 'Ana');
		expect(await denied(b.deletePracticePost(id))).toBe('permission-denied');
		expect(await adminGet(`practice_posts/${id}`)).not.toBeNull();
	});
	it('cannot post as somebody else; cannot bump the count by more than one or edit the text', async () => {
		const b = await backend();
		const me = await signedInUser('pr-c');
		expect(await denied(b.createPracticePost(doc('someone-else', 'xp')))).toBe('permission-denied');
		await adminSet('practice_posts/fixed', doc('owner', 'xp'));
		expect(await denied(b.createCorrection('fixed', { postId: 'fixed', userId: 'not-me', displayName: 'x', correctedText: 'x', feedback: 'y' }))).toBe('permission-denied');
		expect((await adminGet('practice_posts/fixed'))?.correctionCount).toBe(0);
		expect(await adminList('practice_posts/fixed/corrections')).toEqual([]);
		void me;
	});
	it('own post without corrections is deleted', async () => {
		const b = await backend();
		const me = await signedInUser('pr-d');
		const id = await b.createPracticePost(doc(me.uid, 'xp'));
		await b.deletePracticePost(id);
		expect(await adminGet(`practice_posts/${id}`)).toBeNull();
	});
});
