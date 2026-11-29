// The abuse cases of backend-patches/firestore-rules-social.patch. Runs by default (the patch is applied in the monorepo); skipped with `--rules=pre-patch`.
// Each "allowed" case is a write exactly as the Flutter apps make it (UserService.followUser, CommunityLessonsService.toggleLike / addComment / incrementLessonViews),
// so the patch cannot break mobile; each "denied" case is a way to abuse the looser rules.
import { describe, expect, it } from 'vitest';
import { getPublicLesson } from '../../src/lib/features/reader/public-lesson';
import { PATCHED, REST, adminGet, adminSet, backend, idTokenOf, restWrite, signedInUser } from './helpers';

const patch = (path: string, fields: Record<string, unknown>, token: string | null, mask: string[]) =>
  fetch(`${REST}/${path}?${mask.map((m) => `updateMask.fieldPaths=${encodeURIComponent(m)}`).join('&')}&currentDocument.exists=true`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ fields })
  });
const num = (n: number) => ({ integerValue: String(n) });
const arr = (...v: string[]) => ({ arrayValue: { values: v.map((s) => ({ stringValue: s })) } });
const str = (s: string) => ({ stringValue: s });

describe.runIf(PATCHED)('patched rules: followers', () => {
  it('only my own uid may be added to or removed from `followers`, and nothing else on the user may change', async () => {
    const b = await backend();
    const me = await signedInUser('fabuse');
    const token = await idTokenOf(me.email);
    await adminSet('users/fv1', { displayName: 'Victim', followers: ['someone'], isPremium: false, xp: 5 });
    // allowed: the Flutter batch
    await b.setFollow(me.uid, 'fv1', true);
    expect((await adminGet('users/fv1'))?.followers).toEqual(['someone', me.uid]);
    // idempotent re-follow (arrayUnion of a uid that is already there changes nothing) is allowed too
    await b.setFollow(me.uid, 'fv1', true);
    // denied: add somebody else's uid, remove somebody else's uid, change two things, change another field, touch Premium
    expect((await patch('users/fv1', { followers: arr('someone', me.uid, 'mallory') }, token, ['followers'])).status).toBe(403);
    expect((await patch('users/fv1', { followers: arr(me.uid) }, token, ['followers'])).status).toBe(403); // removes "someone"
    expect((await patch('users/fv1', { followers: arr('someone', me.uid), xp: num(999999) }, token, ['followers', 'xp'])).status).toBe(403);
    expect((await patch('users/fv1', { xp: num(999999) }, token, ['xp'])).status).toBe(403);
    expect((await patch('users/fv1', { isPremium: { booleanValue: true } }, token, ['isPremium'])).status).toBe(403);
    expect((await patch('users/fv1', { following: arr('x') }, token, ['following'])).status).toBe(403);
    // signed out: nothing
    expect((await patch('users/fv1', { followers: arr('someone', 'anon') }, null, ['followers'])).status).toBe(403);
    expect((await adminGet('users/fv1'))).toMatchObject({ followers: ['someone', me.uid], xp: 5, isPremium: false });
    // allowed: unfollow removes exactly my uid
    await b.setFollow(me.uid, 'fv1', false);
    expect((await adminGet('users/fv1'))?.followers).toEqual(['someone']);
  });
});

describe.runIf(PATCHED)('patched rules: forum posts', () => {
  it('a like is +1 only with my own like document in the same batch, -1 only when it goes; comments are +1; everything else stays author only', async () => {
    const b = await backend();
    const me = await signedInUser('fpabuse');
    const token = await idTokenOf(me.email);
    await adminSet('forum_posts/fp1', { authorId: 'other', authorName: 'O', content: 'Hello', language: 'fr', likes: 3, commentCount: 2, createdAt: new Date(), tags: [] });
    expect(await b.toggleLike('forum_posts', 'fp1', me.uid)).toBe(true); // the Flutter batch
    expect((await adminGet('forum_posts/fp1'))?.likes).toBe(4);
    await b.addForumComment('fp1', { authorId: me.uid, authorName: 'M', authorPhoto: '', content: 'Hi' });
    expect((await adminGet('forum_posts/fp1'))?.commentCount).toBe(3);
    expect(await b.toggleLike('forum_posts', 'fp1', me.uid)).toBe(false);
    expect((await adminGet('forum_posts/fp1'))?.likes).toBe(3);
    // denied: +5, +1 without a like document of mine, -1 without one, a second +1 for the same person, other fields
    expect((await patch('forum_posts/fp1', { likes: num(8) }, token, ['likes'])).status).toBe(403);
    expect((await patch('forum_posts/fp1', { likes: num(4) }, token, ['likes'])).status).toBe(403);
    expect((await patch('forum_posts/fp1', { likes: num(2) }, token, ['likes'])).status).toBe(403);
    expect((await patch('forum_posts/fp1', { commentCount: num(5) }, token, ['commentCount'])).status).toBe(403);
    expect((await patch('forum_posts/fp1', { commentCount: num(2) }, token, ['commentCount'])).status).toBe(403);
    expect((await patch('forum_posts/fp1', { content: str('Defaced') }, token, ['content'])).status).toBe(403);
    expect((await patch('forum_posts/fp1', { likes: num(4), content: str('Defaced') }, token, ['likes', 'content'])).status).toBe(403);
    expect((await patch('forum_posts/fp1', { authorId: str(me.uid) }, token, ['authorId'])).status).toBe(403);
    expect(await adminGet('forum_posts/fp1')).toMatchObject({ likes: 3, commentCount: 3, content: 'Hello', authorId: 'other' });
    // a like document cannot be written in somebody else's name
    expect((await restWrite('forum_posts/fp1/likes/someone-else', { likedAt: new Date().toISOString() as never }, token)).status).toBe(403);
    // comments: created as myself only; I cannot edit somebody else's
    expect((await restWrite('forum_posts/fp1/comments/forged', { authorId: 'other', content: 'x' }, token)).status).toBe(403);
    await adminSet('forum_posts/fp1/comments/theirs', { authorId: 'other', content: 'x' });
    expect((await restWrite('forum_posts/fp1/comments/theirs', { authorId: 'other', content: 'edited' }, token)).status).toBe(403);
    // the author keeps full control of their own post (the mobile apps)
    const own = await signedInUser('fpowner');
    await adminSet('forum_posts/fp2', { authorId: own.uid, content: 'Mine', language: 'fr', likes: 0, commentCount: 0, createdAt: new Date() });
    const ownToken = await idTokenOf(own.email);
    expect((await patch('forum_posts/fp2', { content: str('Edited') }, ownToken, ['content'])).status).toBe(200);
  });
});

describe.runIf(PATCHED)('patched rules: shared lessons', () => {
  it('likes, comment count and views move by exactly one; the lesson itself stays the author\'s', async () => {
    const b = await backend();
    const me = await signedInUser('lsabuse');
    const token = await idTokenOf(me.email);
    await adminSet('lessons/pl1', { title: 'T', language: 'fr', isPublic: true, userId: 'author', likes: 0, commentCount: 0, views: 10, createdAt: new Date() });
    expect(await b.toggleLike('lessons', 'pl1', me.uid)).toBe(true);
    expect((await patch('lessons/pl1', { views: num(11) }, token, ['views'])).status).toBe(200); // incrementLessonViews
    expect((await patch('lessons/pl1', { commentCount: num(1) }, token, ['commentCount'])).status).toBe(200); // addLessonComment
    expect(await adminGet('lessons/pl1')).toMatchObject({ likes: 1, views: 11, commentCount: 1 });
    expect((await patch('lessons/pl1', { views: num(111) }, token, ['views'])).status).toBe(403);
    expect((await patch('lessons/pl1', { likes: num(50) }, token, ['likes'])).status).toBe(403);
    expect((await patch('lessons/pl1', { title: str('Defaced') }, token, ['title'])).status).toBe(403);
    expect((await patch('lessons/pl1', { isPublic: { booleanValue: false } }, token, ['isPublic'])).status).toBe(403);
    expect((await patch('lessons/pl1', { userId: str(me.uid) }, token, ['userId'])).status).toBe(403); // taking over the lesson
    expect(await b.toggleLike('lessons', 'pl1', me.uid)).toBe(false);
    // my own lesson: create and edit as before; the like document is mine only
    expect((await restWrite('lessons/mine1', { userId: me.uid, title: 'Mine', language: 'fr' }, token)).status).toBe(200);
    expect((await restWrite('lessons/pl1/likes/someone-else', { likedAt: 'x' }, token)).status).toBe(403);
    // an owner may delete their own lesson, but nobody else's
    const other = await fetch(`${REST}/lessons/pl1`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    expect(other.status).toBe(403);
    const del = await fetch(`${REST}/lessons/mine1`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    expect(del.status).toBe(200);
  });
});

describe.runIf(PATCHED)('patched rules: generated lessons', () => {
  it('a private generated lesson can be read by its owner and an admin only; public ones by everyone', async () => {
    const owner = await signedInUser('glowner');
    const other = await signedInUser('glother');
    await adminSet('generated_lessons/gp_priv', { title: 'Secret', language: 'xx', content: 'Secret text', isPublic: false, userId: owner.uid });
    await adminSet('generated_lessons/gp_pub', { title: 'Open', language: 'xx', content: 'Open text', isPublic: true, userId: owner.uid });
    const read = (id: string, token: string | null) => fetch(`${REST}/generated_lessons/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }).then((r) => r.status);
    expect(await read('gp_pub', null)).toBe(200);
    expect(await read('gp_priv', null)).toBe(403);
    expect(await read('gp_priv', await idTokenOf(other.email))).toBe(403);
    expect(await read('gp_priv', await idTokenOf(owner.email))).toBe(200);
    // the query the mobile apps run (public only, by language) still works signed out
    const q = await fetch(`${REST.replace('/documents', '')}/documents:runQuery`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'generated_lessons' }], where: { compositeFilter: { op: 'AND', filters: [{ fieldFilter: { field: { fieldPath: 'language' }, op: 'EQUAL', value: { stringValue: 'xx' } } }, { fieldFilter: { field: { fieldPath: 'isPublic' }, op: 'EQUAL', value: { booleanValue: true } } }] } } } })
    });
    expect(q.status).toBe(200);
    const rows = (await q.json()) as Array<{ document?: { name: string } }>;
    expect(rows.filter((r) => r.document).map((r) => r.document!.name.split('/').pop())).toEqual(['gp_pub']);
    // the web's browser read of a non-bundled lesson: the private lesson is not shown
    expect(await getPublicLesson('gp_priv')).toBeNull();
    expect((await getPublicLesson('gp_pub'))?.source).toBe('generated_lessons');
  });
});
