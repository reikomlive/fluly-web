import { describe, expect, it } from 'vitest';
import { newForumPost } from '../../src/lib/domain/community';
import { PATCHED, adminGet, adminList, adminSet, backend, denied, restWrite, signedInUser } from './helpers';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('forum', () => {
  it('create, live feed, comments with the counter, delete: the author can do all of it', async () => {
    const b = await backend();
    const me = await signedInUser('forum');
    const id = crypto.randomUUID();
    const seen: string[][] = [];
    const stop = b.watchForumPosts('fr', (d) => seen.push(d.map((x) => x.id)));
    await b.createForumPost(id, newForumPost({ id, uid: me.uid, displayName: 'Forum Person', photoUrl: null, content: 'How do you say cat?', language: 'fr' }));
    await expect.poll(() => seen.at(-1)?.includes(id)).toBe(true);
    stop();
    const stored = await adminGet(`forum_posts/${id}`);
    expect(stored).toMatchObject({ authorId: me.uid, content: 'How do you say cat?', language: 'fr', likes: 0, commentCount: 0 });
    expect(stored?.createdAt).toBeTruthy();
    const comments: string[][] = [];
    const stopC = b.watchForumComments(id, (d) => comments.push(d.map((x) => x.id)));
    await b.addForumComment(id, { authorId: me.uid, authorName: 'Forum Person', authorPhoto: '', content: 'Le chat' });
    await expect.poll(() => comments.at(-1)?.length).toBe(1);
    stopC();
    expect((await adminGet(`forum_posts/${id}`))?.commentCount).toBe(1);
    expect((await b.getForumPost(id))?.data.content).toBe('How do you say cat?');
    expect(await b.toggleLike('forum_posts', id, me.uid)).toBe(true); // the author may update the counter
    expect((await adminGet(`forum_posts/${id}`))?.likes).toBe(1);
    expect(await adminGet(`users/${me.uid}/liked_forum_posts/${id}`)).toBeTruthy();
    expect(await b.getLikedIds('forum_posts', me.uid)).toEqual([id]);
    expect(await b.toggleLike('forum_posts', id, me.uid)).toBe(false);
    expect((await adminGet(`forum_posts/${id}`))?.likes).toBe(0);
    await b.deleteForumPost(id);
    expect(await adminGet(`forum_posts/${id}`)).toBeNull();
  });

  it('RULES INCOMPATIBILITY: liking or commenting on somebody else\'s post is refused (the counter update is author only), and the batch is atomic', async () => {
    const b = await backend();
    const me = await signedInUser('forum2');
    await adminSet('forum_posts/others1', { authorId: 'someone-else', authorName: 'S', content: 'Hello', language: 'fr', likes: 0, commentCount: 0, createdAt: new Date(), tags: [] });
    if (PATCHED) {
      expect(await b.toggleLike('forum_posts', 'others1', me.uid)).toBe(true);
      await b.addForumComment('others1', { authorId: me.uid, authorName: 'M', authorPhoto: '', content: 'Hi' });
      const after = await adminGet('forum_posts/others1');
      expect([after?.likes, after?.commentCount]).toEqual([1, 1]);
      expect(await b.toggleLike('forum_posts', 'others1', me.uid)).toBe(false);
      expect((await adminGet('forum_posts/others1'))?.likes).toBe(0);
      return;
    }
    expect(await denied(b.toggleLike('forum_posts', 'others1', me.uid))).toBe('permission-denied');
    expect(await denied(b.addForumComment('others1', { authorId: me.uid, authorName: 'M', authorPhoto: '', content: 'Hi' }))).toBe('permission-denied');
    expect((await adminGet('forum_posts/others1'))?.likes).toBe(0);
    expect(await adminGet(`forum_posts/others1/likes/${me.uid}`)).toBeNull(); // nothing of the batch was written
    expect(await adminList('forum_posts/others1/comments')).toEqual([]);
    // and deleting somebody else's post is refused (deleteForumPost never rejects, but nothing is deleted)
    await b.deleteForumPost('others1');
    expect(await adminGet('forum_posts/others1')).not.toBeNull();
  });
});

describe('shared lessons', () => {
  it('RULES INCOMPATIBILITY: a like on someone else\'s public lesson updates the lesson document, which only its author may do', async () => {
    const b = await backend();
    const me = await signedInUser('lesson');
    await adminSet('lessons/shared1', { title: 'Le chat', language: 'fr', isPublic: true, userId: 'author-x', likes: 0, createdAt: new Date(), content: 'Bonjour.' });
    const seen: string[] = [];
    const stop = b.watchCommunityLessons('fr', (d) => seen.push(...d.map((x) => x.id)));
    await expect.poll(() => seen.includes('shared1')).toBe(true);
    stop();
    if (PATCHED) {
      expect(await b.toggleLike('lessons', 'shared1', me.uid)).toBe(true);
      expect((await adminGet('lessons/shared1'))?.likes).toBe(1);
      expect(await b.toggleLike('lessons', 'shared1', me.uid)).toBe(false);
      expect((await adminGet('lessons/shared1'))?.likes).toBe(0);
      return;
    }
    expect(await denied(b.toggleLike('lessons', 'shared1', me.uid))).toBe('permission-denied');
    expect((await adminGet('lessons/shared1'))?.likes).toBe(0);
  });

  it('saving a lesson to the library writes a private copy once; the second save is refused by the duplicate check', async () => {
    const b = await backend();
    const me = await signedInUser('save');
    const lesson = { id: 'shared2', title: 'Le chien', language: 'fr', isPublic: true, userId: 'author-y', content: 'Bonjour.', sentences: ['Bonjour.'] };
    expect(await b.saveLessonToLibrary(lesson, me.uid)).toBe(true);
    expect(await b.saveLessonToLibrary(lesson, me.uid)).toBe(false);
    const ids = (await adminList('lessons')).filter((x) => x !== 'shared1');
    const copy = (await Promise.all(ids.map((i) => adminGet(`lessons/${i}`)))).find((d) => d?.userId === me.uid);
    expect(copy).toMatchObject({ title: 'Le chien', originalAuthorId: 'author-y', isPublic: false, isFavorite: false, progress: 0, isLocal: false });
  });

  it('prefix search over titles and over forum content', async () => {
    const b = await backend();
    await signedInUser('search');
    await adminSet('lessons/s1', { title: 'Alpha one', language: 'it', isPublic: true, userId: 'x', createdAt: new Date() });
    await adminSet('lessons/s2', { title: 'Alpine', language: 'it', isPublic: true, userId: 'x', createdAt: new Date() });
    await adminSet('lessons/s3', { title: 'Beta', language: 'it', isPublic: true, userId: 'x', createdAt: new Date() });
    await adminSet('forum_posts/fs1', { authorId: 'x', content: 'Ciao come stai', language: 'it', createdAt: new Date() });
    expect((await b.searchCommunity('lessons', 'Alp', 'it')).map((d) => d.id).sort()).toEqual(['s1', 's2']);
    expect((await b.searchCommunity('forum_posts', 'Ciao', 'it-IT')).map((d) => d.id)).toEqual(['fs1']);
  });
});

describe('reports and people', () => {
  it('a report is created by any signed-in user and readable only by an admin; people cards skip me and the blocked', async () => {
    const b = await backend();
    const me = await signedInUser('report');
    await b.reportContent({ reporterId: me.uid, contentId: 'p1', contentType: 'forum_post', reason: 'Spam', description: '' });
    const ids = await adminList('reports');
    const mine = (await Promise.all(ids.map((i) => adminGet(`reports/${i}`)))).find((r) => r?.reporterId === me.uid);
    expect(mine).toMatchObject({ contentId: 'p1', contentType: 'forum_post', reason: 'Spam', status: 'pending' });
    expect(mine?.createdAt).toBeTruthy();
    // a normal user cannot read reports (REST as the user)
    const { idTokenOf } = await import('./helpers');
    const token = await idTokenOf(me.email);
    const res = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}/v1/projects/demo-fluly/databases/(default)/documents/reports/${ids[0]}`, { headers: { Authorization: `Bearer ${token}` } });
    expect(res.status).toBe(403);
    for (let i = 0; i < 3; i++) await adminSet(`users/ppl${i}`, { displayName: `P${i}`, lastLoginDate: new Date(Date.now() - i * 1000), nativeLanguage: 'fr', targetLanguages: ['en'], email: 'x@private.example', location: { latitude: 1, longitude: 2 }, isOnline: i === 0 });
    const people = await b.getCommunityUsers(me.uid, ['ppl1'], 100);
    expect(people.some((p) => p.id === me.uid || p.id === 'ppl1')).toBe(false);
    expect(people.find((p) => p.id === 'ppl0')).toMatchObject({ displayName: 'P0', isOnline: true });
    expect(JSON.stringify(people)).not.toMatch(/private\.example|latitude/);
    void wait; void restWrite;
  });
});

describe.runIf(!PATCHED)('current rules: a lesson can be taken over', () => {
  it('RULES HOLE: the lessons write rule only checks the NEW userId, so anyone signed in can rewrite any lesson by putting their own uid into it', async () => {
    const me = await signedInUser('takeover');
    await adminSet('lessons/victim1', { title: 'Original', userId: 'author-z', language: 'fr', isPublic: true });
    const { idTokenOf } = await import('./helpers');
    const res = await restWrite('lessons/victim1', { title: 'Defaced', userId: me.uid, language: 'fr', isPublic: true }, await idTokenOf(me.email));
    expect(res.status).toBe(200);
    expect((await adminGet('lessons/victim1'))?.title).toBe('Defaced');
  });
});
