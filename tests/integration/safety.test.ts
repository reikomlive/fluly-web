import { describe, expect, it } from 'vitest';
import { adminGet, adminList, adminSet, backend, denied, signedInUser } from './helpers';

// UserService.blockUser / unblockUser / reportUser against the real firestore.rules.
describe('block, unblock and report', () => {
  it('blockUser adds to blockedUsers and removes the person from following and friends in one write; unblockUser removes only the block', async () => {
    const b = await backend();
    const me = await signedInUser('safe1', 'Ana');
    await adminSet(`users/${me.uid}`, { displayName: 'Ana', following: ['bob', 'cy'], friends: ['bob'], blockedUsers: ['old'], isPremium: false });
    await b.blockUser(me.uid, 'bob');
    expect(await adminGet(`users/${me.uid}`)).toMatchObject({ blockedUsers: ['old', 'bob'], following: ['cy'], friends: [] });
    await b.blockUser(me.uid, 'bob'); // blocking twice keeps one entry
    expect(((await adminGet(`users/${me.uid}`)) ?? {}).blockedUsers).toEqual(['old', 'bob']);
    await b.unblockUser(me.uid, 'bob');
    expect(await adminGet(`users/${me.uid}`)).toMatchObject({ blockedUsers: ['old'], following: ['cy'] });
  });

  it("nobody can block as somebody else: the write on another person's document is refused and changes nothing", async () => {
    const b = await backend();
    const me = await signedInUser('safe2', 'Ana');
    await adminSet('users/victim', { displayName: 'Victim', blockedUsers: ['z'], following: ['x'] });
    expect(await denied(b.blockUser('victim', me.uid))).toBe('permission-denied');
    expect(await denied(b.unblockUser('victim', 'z'))).toBe('permission-denied');
    expect(await adminGet('users/victim')).toMatchObject({ blockedUsers: ['z'], following: ['x'] });
  });

  it('reportUser stores the report as Flutter does: targetId, type user, reporterId, reason, server time, pending', async () => {
    const b = await backend();
    const me = await signedInUser('safe3', 'Ana');
    const before = await adminList('reports');
    await b.reportUser(me.uid, 'someone-bad', 'Spam in chat');
    const added = (await adminList('reports')).filter((id) => !before.includes(id));
    expect(added).toHaveLength(1);
    const doc = await adminGet(`reports/${added[0]}`);
    expect(doc).toMatchObject({ targetId: 'someone-bad', type: 'user', reporterId: me.uid, reason: 'Spam in chat', status: 'pending' });
    expect(doc?.timestamp).toBeTruthy();
  });

  it("a report cannot be filed in somebody else's name", async () => {
    const b = await backend();
    await signedInUser('safe4', 'Ana');
    expect(await denied(b.reportUser('another-uid', 'bob', 'x'))).toBe('permission-denied');
  });
});
