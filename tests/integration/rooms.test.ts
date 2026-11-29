import { describe, expect, it } from 'vitest';
import { memberToMap, newRoomDoc, parseRoom } from '../../src/lib/domain/rooms';
import { PATCHED, adminGet, adminSet, backend, denied, idTokenOf, PASSWORD, restWrite, signedInUser, waitForSession } from './helpers';

type U = { uid: string; email: string };
/** Signs in again as somebody created earlier with signedInUser. */
async function as(u: U): Promise<U> {
	const b = await backend();
	expect(await b.signInWithEmail(u.email, PASSWORD)).toBe('ok');
	await waitForSession(u.uid);
	return u;
}

const mk = (id: string, host: { uid: string }, extra: Record<string, unknown> = {}) => ({ ...newRoomDoc({ id, hostId: host.uid, hostName: 'Host', hostAvatarUrl: null, xp: 3, title: 'T', description: '', language: 'French', level: 'A1', maxMembers: 4, password: '' }), ...extra }) as Record<string, never>;
const me = (u: { uid: string }, name = 'M') => memberToMap({ uid: u.uid, displayName: name, avatarUrl: null, joinedAt: Date.now(), isHost: false, xp: 1 });

// The room secret rules came after the saved pre-patch file (a room delete also deletes its secret): current rules only.
describe.runIf(PATCHED)('live rooms against the real rules', () => {
	it('create (host only), list live, join, leave', async () => {
		const b = await backend();
		const host = await signedInUser('rm-host', 'Host');
		expect(await b.roomExists('rm-r1')).toBe(false);
		await b.createRoom('rm-r1', mk('rm-r1', host));
		expect(await b.roomExists('rm-r1')).toBe(true);
		expect(await denied(b.createRoom('rm-r1x', mk('rm-r1x', { uid: 'somebody-else' })))).toBe('permission-denied');
		const seen: string[][] = [];
		const stop = b.watchRooms((d) => seen.push(d.map((x) => x.id)));
		await expect.poll(() => seen.at(-1)).toContain('rm-r1');
		stop();
		const guest = await signedInUser('rm-guest', 'Guest');
		await b.joinRoom('rm-r1', me(guest, 'Guest'));
		expect(parseRoom('rm-r1', (await adminGet('rooms/rm-r1'))!)).toMatchObject({ memberCount: 2 });
		await b.joinRoom('rm-r1', me(guest, 'Guest')); // already a member: nothing changes
		expect((await adminGet('rooms/rm-r1'))?.memberCount).toBe(2);
		await b.leaveRoom('rm-r1', guest.uid);
		expect((await adminGet('rooms/rm-r1'))?.memberCount).toBe(1);
		let room: unknown;
		const stopRoom = b.watchRoom('rm-r1', (d) => (room = d));
		await expect.poll(() => room).toBeTruthy();
		stopRoom();
	});

	it('a banned person is refused by the client check and by the rules when the check is skipped', async () => {
		const b = await backend();
		const host = await signedInUser('rm-host2', 'Host');
		const bad = await signedInUser('rm-bad', 'Bad');
		const doc = mk('rm-r2', host, { bannedUserIds: [bad.uid] as never });
		await as(host);
		await b.createRoom('rm-r2', doc);
		await as(bad);
		await expect(b.joinRoom('rm-r2', me(bad))).rejects.toThrow('BANNED_USER');
		// forced: the same document with one more member
		const forced = { ...(await adminGet('rooms/rm-r2'))!, members: [...(doc.members as never[]), me(bad)] as never, memberCount: 2 as never };
		const res = await restWrite('rooms/rm-r2', forced as never, await idTokenOf(bad.email));
		expect(res.status).toBe(403);
		expect((await adminGet('rooms/rm-r2'))?.memberCount).toBe(1);
	});

	it('only the host kicks, approves, edits and closes; a banned person may ask to come back', async () => {
		const b = await backend();
		const host = await signedInUser('rm-host3', 'Host');
		const guest = await signedInUser('rm-guest3', 'Guest');
		await as(host);
		await b.createRoom('rm-r3', mk('rm-r3', host));
		await as(guest);
		await b.joinRoom('rm-r3', me(guest, 'Guest'));
		// a guest cannot kick or approve
		expect(await denied(b.kickFromRoom('rm-r3', host.uid))).toBe('permission-denied');
		expect(await denied(b.deleteRoom('rm-r3'))).toBe('permission-denied');
		// the host kicks the guest (members and ban list in one write)
		await as(host);
		await b.kickFromRoom('rm-r3', guest.uid);
		expect(await adminGet('rooms/rm-r3')).toMatchObject({ memberCount: 1, bannedUserIds: [guest.uid] });
		// the banned guest asks to come back
		await as(guest);
		await b.requestRejoin('rm-r3', { uid: guest.uid, displayName: 'Guest', avatarUrl: null, requestedAt: 1 });
		expect(((await adminGet('rooms/rm-r3'))?.joinRequests as unknown[]).length).toBe(1);
		// ...but cannot approve themselves
		expect(await denied(b.resolveRejoin('rm-r3', guest.uid, true))).toBe('permission-denied');
		// the host approves: unbanned and the request dropped
		await as(host);
		await b.resolveRejoin('rm-r3', guest.uid, true);
		expect(await adminGet('rooms/rm-r3')).toMatchObject({ bannedUserIds: [], joinRequests: [] });
		await b.deleteRoom('rm-r3');
		expect(await adminGet('rooms/rm-r3')).toBeNull();
	});

	it('blocked users are read from the user document', async () => {
		const b = await backend();
		await adminSet('users/rm-blocker', { displayName: 'B', blockedUsers: ['x', 'y'] });
		expect(await b.getBlockedUsers('rm-blocker')).toEqual(['x', 'y']);
		expect(await b.getBlockedUsers('rm-nobody')).toEqual([]);
	});
});
