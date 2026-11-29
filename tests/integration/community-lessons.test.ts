import { describe, expect, it } from 'vitest';
import { newLessonComment, parseLessonComment } from '../../src/lib/domain/community';
import { PATCHED, adminGet, adminList, adminSet, backend, denied, signedInUser } from './helpers';

const geo = (lat: number, lng: number) => ({ $geo: { lat, lng } });
const lesson = (extra: Record<string, unknown> = {}) => ({ title: 'T', language: 'fr', isPublic: true, userId: 'author', likes: 0, commentCount: 0, views: 10, createdAt: new Date(), ...extra }) as never;

describe('shared lesson views', () => {
	it('incrementLessonViews adds exactly one per call to somebody else\'s lesson and never rejects', async () => {
		const b = await backend();
		await signedInUser('views');
		await adminSet('lessons/v1', lesson());
		if (!PATCHED) {
			// before firestore-rules-social.patch the counter update is refused for somebody else's lesson (swallowed, as in Flutter)
			await b.incrementLessonViews('v1');
			expect((await adminGet('lessons/v1'))?.views).toBe(10);
			return;
		}
		await b.incrementLessonViews('v1');
		await b.incrementLessonViews('v1');
		expect((await adminGet('lessons/v1'))?.views).toBe(12);
		expect((await adminGet('lessons/v1'))?.title).toBe('T');
		// a lesson without a counter yet starts at one; a lesson that does not exist is ignored
		const { views: _v, ...noViews } = lesson() as Record<string, unknown>;
		await adminSet('lessons/v2', noViews as never);
		await b.incrementLessonViews('v2');
		expect((await adminGet('lessons/v2'))?.views).toBe(1);
		await b.incrementLessonViews('does-not-exist');
	});
});

describe('shared lesson comments', () => {
	it('adds the comment and bumps commentCount in one batch; the feed lists the newest first', async () => {
		const b = await backend();
		const me = await signedInUser('lc');
		await adminSet('lessons/c1', lesson());
		if (!PATCHED) {
			// before firestore-rules-social.patch the commentCount bump is refused, so the whole batch is
			expect(await denied(b.addLessonComment('c1', newLessonComment({ uid: me.uid, displayName: 'Ana', photoUrl: null, text: 'first' })))).toBeTruthy();
			expect(await adminList('lessons/c1/comments')).toEqual([]);
			return;
		}
		const seen: string[][] = [];
		const stop = b.watchLessonComments('c1', (d) => seen.push(d.map((x) => String(x.data.text))));
		await b.addLessonComment('c1', newLessonComment({ uid: me.uid, displayName: 'Ana', photoUrl: null, text: 'first' }));
		await new Promise((r) => setTimeout(r, 150));
		await b.addLessonComment('c1', newLessonComment({ uid: me.uid, displayName: 'Ana', photoUrl: 'https://example.com/a.png', text: 'second' }));
		await expect.poll(() => seen.at(-1)).toEqual(['second', 'first']);
		stop();
		expect((await adminGet('lessons/c1'))?.commentCount).toBe(2);
		const ids = await adminList('lessons/c1/comments');
		expect(ids.length).toBe(2);
		const stored = await adminGet(`lessons/c1/comments/${ids[0]}`);
		expect(stored).toMatchObject({ authorId: me.uid, authorName: 'Ana' });
		expect(stored?.createdAt).toBeTruthy();
		expect(parseLessonComment(ids[0], stored as never).authorName).toBe('Ana');
	});

	it('a comment on a lesson that does not exist writes nothing (the batch is atomic)', async () => {
		const b = await backend();
		const me = await signedInUser('lc2');
		expect(await denied(b.addLessonComment('missing-lesson', newLessonComment({ uid: me.uid, displayName: 'Ana', photoUrl: null, text: 'x' })))).toBeTruthy();
		expect(await adminList('lessons/missing-lesson/comments')).toEqual([]);
	});

	// backend-patches/firestore-lesson-comments.patch: set LESSON_COMMENTS_PATCHED=1 and FLULY_RULES to the patched rules to run the stricter half.
	it.skipIf(!PATCHED)('the comment rules: what the current rules allow and what the proposed patch forbids', async () => {
		const b = await backend();
		const me = await signedInUser('lc3');
		await adminSet('lessons/c3', lesson());
		await b.addLessonComment('c3', newLessonComment({ uid: me.uid, displayName: 'Ana', photoUrl: null, text: 'mine' }));
		const mine = (await adminList('lessons/c3/comments'))[0];
		const forged = newLessonComment({ uid: 'somebody-else', displayName: 'Victim', photoUrl: null, text: 'forged' });
		if (process.env.LESSON_COMMENTS_PATCHED) {
			expect(await denied(b.addLessonComment('c3', forged))).toBe('permission-denied');
			expect((await adminGet('lessons/c3'))?.commentCount).toBe(1);
		} else {
			// today any signed-in person may post in somebody else's name (documented in ARCHITECTURE.md; the patch closes it)
			await b.addLessonComment('c3', forged);
			expect((await adminGet('lessons/c3'))?.commentCount).toBe(2);
		}
		expect(mine).toBeTruthy();
	});
});

describe('nearby people (real rules, coarse positions)', () => {
	const person = (name: string, extra: Record<string, unknown>) => ({ displayName: name, nativeLanguage: 'fr', targetLanguages: ['en'], languageLevels: { en: 'A2' }, topics: ['music'], email: `${name}@example.com`, ...extra }) as never;

	it('finds people inside the 300 km box by coarse or legacy position, drops me and the blocked, and returns cards without any position or email', async () => {
		const b = await backend();
		const me = await signedInUser('nb');
		await adminSet('users/nb-near', person('near', { coarseLocation: geo(33.8, -7.4), countryCode: 'MA' }));
		await adminSet('users/nb-legacy', person('legacy', { location: geo(33.5731, -7.5898), countryCode: 'MA' }));
		await adminSet('users/nb-blocked', person('blocked', { coarseLocation: geo(33.6, -7.6), countryCode: 'MA' }));
		await adminSet('users/nb-far', person('far', { coarseLocation: geo(48.8, 2.4), countryCode: 'FR' }));
		await adminSet('users/nb-none', person('none', { countryCode: 'MA' }));
		const r = await b.getNearbyPeople({ me: me.uid, blocked: ['nb-blocked'], center: { lat: 33.6, lng: -7.6 }, countryCode: 'MA' });
		expect(r.map((c) => c.id).sort()).toEqual(['nb-legacy', 'nb-near']);
		const text = JSON.stringify(r);
		for (const forbidden of ['latitude', 'longitude', 'coarseLocation', '"location"', '33.5731', '33.8', '@example.com', 'email']) expect(text).not.toContain(forbidden);
	});

	it('uses the country when nobody is in the box, and only people who have a position', async () => {
		const b = await backend();
		const me = await signedInUser('nb2');
		await adminSet('users/nc-1', person('one', { coarseLocation: geo(35.7, -5.8), countryCode: 'ES' }));
		await adminSet('users/nc-2', person('two', { countryCode: 'ES' }));
		const r = await b.getNearbyPeople({ me: me.uid, blocked: [], center: { lat: -40, lng: 100 }, countryCode: 'ES' });
		expect(r.map((c) => c.id)).toEqual(['nc-1']);
		expect(await b.getNearbyPeople({ me: me.uid, blocked: [], center: null, countryCode: null })).toEqual([]);
	});

	it('saving a location writes the grid position to the public document and the same grid position to the private profile, never the raw reading', async () => {
		const b = await backend();
		const me = await signedInUser('nb3');
		const { buildProfileUpdate } = await import('../../src/lib/domain/profile');
		await b.updateProfile(me.uid, buildProfileUpdate({ countryCode: 'MA', location: { lat: 33.57311, lng: -7.58984 } }));
		const pub = await adminGet(`users/${me.uid}`);
		const priv = await adminGet(`users/${me.uid}/private/profile`);
		expect(JSON.stringify(pub?.coarseLocation)).toMatch(/33\.6/);
		expect(JSON.stringify(priv?.location)).toMatch(/33\.6/);
		expect(JSON.stringify([pub, priv])).not.toMatch(/33\.57|7\.58/);
		expect(pub).not.toHaveProperty('location');
		await b.updateProfile(me.uid, buildProfileUpdate({ location: null }));
		expect((await adminGet(`users/${me.uid}`))?.coarseLocation).toBeNull();
	});
});

describe('sharing a lesson in the inbox (real rules)', () => {
	it('the preview reads lessons/{id} (null when missing), and the share message reaches the other person and reads back as the same lesson', async () => {
		const { extractLessonId, lessonShareText } = await import('../../src/lib/domain/chat');
		const b = await backend();
		const a = await signedInUser('sh-a', 'Ana');
		const o = await signedInUser('sh-o', 'Otto');
		await adminSet('lessons/shared1', lesson({ title: 'Le chat' }));
		expect((await b.getSharedLesson('shared1'))?.data.title).toBe('Le chat');
		expect(await b.getSharedLesson('nope')).toBeNull();
		const chatId = await b.startChat({ me: a.uid, other: o.uid, myName: 'Ana', otherName: 'Otto', myPhoto: null, otherPhoto: null });
		expect(await b.sendChatMessage({ chatId, senderId: a.uid, text: lessonShareText('Le chat', 'shared1'), senderName: 'Ana', senderPhoto: null, otherName: 'Otto', otherPhoto: null })).toBe('sent');
		const ids = await adminList(`private_chats/${chatId}/messages`);
		expect(ids).toHaveLength(1);
		const stored = await adminGet(`private_chats/${chatId}/messages/${ids[0]}`);
		expect(extractLessonId(String(stored?.text))).toBe('shared1');
		expect((await adminGet(`private_chats/${chatId}`))?.lastMessage).toContain('Check out this lesson: Le chat');
	});
});
