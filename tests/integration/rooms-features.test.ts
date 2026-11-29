// Live room features against the real rules: lock, rename, spotlight, whiteboard, shared YouTube, bans, and leaving when the page closes.
// Every "allowed" write is the one the web makes (the same fields RoomBloc writes); every "denied" one is a member trying a host action.
// `npm run test:integration -- --rules=rooms-patch` runs it with backend-patches/firestore-rules-rooms.patch applied to the rules copy.
import { describe, expect, it } from 'vitest';
import { grantBoardUpdate, kickUpdate, memberToMap, newRoomDoc, playYoutubeUpdate, stopFeatureUpdate, youtubeRequest, youtubeSyncUpdate } from '../../src/lib/domain/rooms';
import { boardObjectToMap, newStroke, newText, parseBoardObject } from '../../src/lib/domain/whiteboard';
import { PASSWORD, REST, adminGet, adminList, adminSet, backend, denied, idTokenOf, signedInUser, waitForSession } from './helpers';

const ROOMS_PATCHED = process.env.RULES_MODE === 'rooms-patch';
const CURRENT = process.env.RULES_MODE === undefined || process.env.RULES_MODE === 'current';

type U = { uid: string; email: string };
async function as(u: U): Promise<U> {
	const b = await backend();
	expect(await b.signInWithEmail(u.email, PASSWORD)).toBe('ok');
	await waitForSession(u.uid);
	return u;
}
const doc = (id: string, host: U, extra: Record<string, unknown> = {}) => ({ ...newRoomDoc({ id, hostId: host.uid, hostName: 'Host', hostAvatarUrl: null, xp: 3, title: 'Talk', description: 'd', language: 'French', level: 'A1', maxMembers: 6, password: '' }), ...extra }) as Record<string, never>;
const member = (u: U, name = 'M') => memberToMap({ uid: u.uid, displayName: name, avatarUrl: null, joinedAt: 1_700_000_000_000, isHost: false, xp: 1 });

// ---- raw REST writes judged by the rules (what a modified client could send) ----
function enc(v: unknown): Record<string, unknown> {
	if (v === null || v === undefined) return { nullValue: null };
	if (typeof v === 'string') return { stringValue: v };
	if (typeof v === 'boolean') return { booleanValue: v };
	if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
	if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
	return { mapValue: { fields: Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, enc(x)])) } };
}
async function forge(path: string, fields: Record<string, unknown>, user: U): Promise<number> {
	const mask = Object.keys(fields).map((m) => `updateMask.fieldPaths=${encodeURIComponent(m)}`).join('&');
	const res = await fetch(`${REST}/${path}?${mask}&currentDocument.exists=true`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json', Authorization: `Bearer ${await idTokenOf(user.email)}` },
		body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, enc(x)])) })
	});
	return res.status;
}

/** A room with the host and one guest in it. */
async function roomWithGuest(id: string, extra: Record<string, unknown> = {}) {
	const b = await backend();
	const host = await signedInUser(`${id}-h`, 'Host');
	const guest = await signedInUser(`${id}-g`, 'Guest');
	await as(host);
	await b.createRoom(id, doc(id, host, extra));
	await as(guest);
	await b.joinRoom(id, member(guest, 'Guest'));
	return { b, host, guest };
}

describe('live room host tools against the real rules', () => {
	it('only the host renames, pauses (isPrivate), spotlights, plays a video and syncs it', async () => {
		const { b, host, guest } = await roomWithGuest('rf-host');
		// the guest is refused every host action, through the app and through raw writes
		expect(await denied(b.updateRoom('rf-host', { title: 'Mine now', description: 'x' }))).toBe('permission-denied');
		expect(await denied(b.updateRoom('rf-host', { isPrivate: true }))).toBe('permission-denied');
		expect(await denied(b.updateRoom('rf-host', { spotlightedUserId: guest.uid }))).toBe('permission-denied');
		expect(await denied(b.updateRoom('rf-host', playYoutubeUpdate('https://youtu.be/dQw4w9WgXcQ')))).toBe('permission-denied');
		expect(await denied(b.updateRoom('rf-host', youtubeSyncUpdate('paused', 10)))).toBe('permission-denied');
		expect(await denied(b.updateRoom('rf-host', { hostId: guest.uid }))).toBe('permission-denied');
		expect(await forge('rooms/rf-host', { title: 'forged' }, guest)).toBe(403);
		expect(await forge('rooms/rf-host', { isPrivate: true }, guest)).toBe(403);
		expect(await adminGet('rooms/rf-host')).toMatchObject({ title: 'Talk', isPrivate: false, spotlightedUserId: null, activeFeature: null });
		// the host may
		await as(host);
		await b.updateRoom('rf-host', { title: 'New topic', description: 'New text' });
		await b.updateRoom('rf-host', { isPrivate: true });
		await b.updateRoom('rf-host', { spotlightedUserId: guest.uid });
		await b.updateRoom('rf-host', playYoutubeUpdate('https://youtu.be/dQw4w9WgXcQ', 5));
		await b.updateRoom('rf-host', youtubeSyncUpdate('paused', 42.7, 6));
		expect(await adminGet('rooms/rf-host')).toMatchObject({ title: 'New topic', description: 'New text', isPrivate: true, spotlightedUserId: guest.uid, activeFeature: 'youtube', activeFeatureData: 'https://youtu.be/dQw4w9WgXcQ', activeFeatureState: { status: 'paused', position: 42, updatedAt: 6 } });
		// a paused (isPrivate) room is out of the public list (Flutter's query and the web's visibleRooms filter on it)
		await b.updateRoom('rf-host', { isPrivate: false });
		expect((await adminGet('rooms/rf-host'))?.isPrivate).toBe(false);
		await b.updateRoom('rf-host', stopFeatureUpdate());
		expect(await adminGet('rooms/rf-host')).toMatchObject({ activeFeature: 'none', activeFeatureData: null });
	});

	it('a member cannot ban, unban themselves, or close the room; a banned person cannot rejoin', async () => {
		const { b, host, guest } = await roomWithGuest('rf-ban');
		const other = await signedInUser('rf-ban-o', 'Other');
		await b.joinRoom('rf-ban', member(other, 'Other'));
		// other (a member) tries to ban the guest: the ban list is host only
		const now = (await adminGet('rooms/rf-ban'))!;
		expect(await denied(b.kickFromRoom('rf-ban', guest.uid))).toBe('permission-denied');
		expect(await forge('rooms/rf-ban', { bannedUserIds: [guest.uid] }, other)).toBe(403);
		expect(await forge('rooms/rf-ban', kickUpdate(now, guest.uid), other)).toBe(403);
		expect(await denied(b.deleteRoom('rf-ban'))).toBe('permission-denied');
		// the host bans the guest
		await as(host);
		await b.kickFromRoom('rf-ban', guest.uid);
		expect((await adminGet('rooms/rf-ban'))?.bannedUserIds).toEqual([guest.uid]);
		// the guest cannot come back: not through the app, not by a raw write, not by unbanning themselves
		await as(guest);
		await expect(b.joinRoom('rf-ban', member(guest, 'Guest'))).rejects.toThrow('BANNED_USER');
		const after = (await adminGet('rooms/rf-ban'))!;
		const forced = [...(after.members as unknown[]), member(guest, 'Guest')];
		expect(await forge('rooms/rf-ban', { members: forced, memberCount: forced.length }, guest)).toBe(403);
		expect(await forge('rooms/rf-ban', { bannedUserIds: [] }, guest)).toBe(403);
		expect(await denied(b.resolveRejoin('rf-ban', guest.uid, true))).toBe('permission-denied');
		expect(((await adminGet('rooms/rf-ban'))?.members as Array<{ uid: string }>).map((m) => m.uid)).not.toContain(guest.uid);
	});

	it('the board: the host grants it, only its owner draws on it, everyone signed in sees it, the owner or the host stops it', async () => {
		const { b, host, guest } = await roomWithGuest('rf-board');
		// the guest asks (own uid only), cannot grant it to themselves
		await b.updateRoom('rf-board', {}, { union: { boardRequests: [guest.uid] } });
		expect((await adminGet('rooms/rf-board'))?.boardRequests).toEqual([guest.uid]);
		expect(await denied(b.updateRoom('rf-board', {}, { union: { boardRequests: [host.uid] } }))).toBe('permission-denied');
		const g = grantBoardUpdate(guest.uid);
		expect(await denied(b.updateRoom('rf-board', g.fields, { remove: g.remove }))).toBe('permission-denied');
		await as(host);
		await b.updateRoom('rf-board', g.fields, { remove: g.remove });
		expect(await adminGet('rooms/rf-board')).toMatchObject({ activeFeature: 'whiteboard', activeFeatureData: guest.uid, boardRequests: [] });
		// the guest draws on their own board, in the Flutter document shape (createdAt is a Timestamp)
		await as(guest);
		const stroke = newStroke('1700000000001', [{ x: 1500, y: 1500 }, { x: 1510, y: 1520 }], 0xfff44336, 1_700_000_000_001);
		await b.setBoardObject('rf-board', guest.uid, stroke.id, boardObjectToMap(stroke));
		const text = newText('1700000000002', { x: 1400, y: 1400 }, 'Bonjour', 0xff000000, 1_700_000_000_002);
		await b.setBoardObject('rf-board', guest.uid, text.id, boardObjectToMap(text));
		await b.moveBoardObject('rf-board', guest.uid, text.id, 1420, 1430);
		const raw = await fetch(`${REST}/rooms/rf-board/whiteboards/${guest.uid}/objects/${stroke.id}`, { headers: { Authorization: 'Bearer owner' } }).then((r) => r.json());
		expect(raw.fields.createdAt).toHaveProperty('timestampValue'); // WhiteboardObject.fromMap casts `as Timestamp`
		expect(raw.fields.color).toEqual({ integerValue: String(0xfff44336) });
		// the host sees it (oldest first) but cannot write on it
		await as(host);
		const seen: string[][] = [];
		const stop = b.watchBoard('rf-board', guest.uid, (docs) => seen.push(docs.map((d) => d.id)));
		await expect.poll(() => seen.at(-1)).toEqual([stroke.id, text.id]);
		stop();
		const got = await new Promise<Record<string, unknown>[]>((res) => {
			const s = b.watchBoard('rf-board', guest.uid, (docs) => {
				if (docs.length === 2) {
					s();
					res(docs.map((d) => ({ id: d.id, ...d.data })));
				}
			});
		});
		expect(parseBoardObject(text.id, got[1])).toMatchObject({ type: 'text', text: 'Bonjour', posX: 1420, posY: 1430, fontSize: 24, createdAt: 1_700_000_000_002 });
		expect(await denied(b.setBoardObject('rf-board', guest.uid, '666', boardObjectToMap(stroke)))).toBe('permission-denied');
		expect(await denied(b.deleteBoardObject('rf-board', guest.uid, stroke.id))).toBe('permission-denied');
		// the owner erases one and clears the rest
		await as(guest);
		await b.deleteBoardObject('rf-board', guest.uid, stroke.id);
		await b.clearBoard('rf-board', guest.uid);
		const left = await fetch(`${REST}/rooms/rf-board/whiteboards/${guest.uid}/objects`, { headers: { Authorization: 'Bearer owner' } }).then((r) => r.json());
		expect(left.documents ?? []).toEqual([]);
		// the owner stops sharing their own board (isStoppingOwnWhiteboard), but cannot stop the host's
		await b.updateRoom('rf-board', stopFeatureUpdate());
		expect((await adminGet('rooms/rf-board'))?.activeFeature).toBe('none');
		await as(host);
		await b.updateRoom('rf-board', grantBoardUpdate(host.uid).fields);
		await as(guest);
		expect(await denied(b.updateRoom('rf-board', stopFeatureUpdate()))).toBe('permission-denied');
	});

	it('video requests: a member adds and cancels their own; the host plays it and the request goes', async () => {
		const { b, host, guest } = await roomWithGuest('rf-yt');
		const req = youtubeRequest(guest.uid, 'https://youtu.be/dQw4w9WgXcQ', 11);
		await b.updateRoom('rf-yt', {}, { union: { youtubeRequests: [req] } });
		expect((await adminGet('rooms/rf-yt'))?.youtubeRequests).toEqual([req]);
		await b.updateRoom('rf-yt', {}, { remove: { youtubeRequests: [req] } });
		expect((await adminGet('rooms/rf-yt'))?.youtubeRequests).toEqual([]);
		await b.updateRoom('rf-yt', {}, { union: { youtubeRequests: [req] } });
		await as(host);
		await b.updateRoom('rf-yt', playYoutubeUpdate(req.url as string, 12), { remove: { youtubeRequests: [req] } });
		expect(await adminGet('rooms/rf-yt')).toMatchObject({ activeFeature: 'youtube', activeFeatureData: req.url, youtubeRequests: [] });
	});

	it('closing the page removes exactly my entry (keepalive REST commit)', async () => {
		const { b, guest } = await roomWithGuest('rf-unload');
		const before = (await adminGet('rooms/rf-unload'))!;
		expect(before.memberCount).toBe(2);
		const mine = (before.members as Array<Record<string, unknown>>).find((m) => m.uid === guest.uid)!;
		b.leaveRoomOnUnload('rf-unload', mine, await idTokenOf(guest.email));
		await expect.poll(async () => (await adminGet('rooms/rf-unload'))?.memberCount).toBe(1);
		const after = (await adminGet('rooms/rf-unload'))!;
		expect((after.members as Array<{ uid: string }>).map((m) => m.uid)).not.toContain(guest.uid);
		// a second one (already gone) is refused by the rules and changes nothing
		b.leaveRoomOnUnload('rf-unload', mine, await idTokenOf(guest.email));
		await new Promise((r) => setTimeout(r, 300));
		expect((await adminGet('rooms/rf-unload'))?.memberCount).toBe(1);
	});
});

// Every writer of `reports`, in the shape it writes (reporterId is the reporter in all of them).
const REPORT_KINDS: Array<{ name: string; doc: (reporter: string) => Record<string, unknown> }> = [
	{ name: 'room (RoomBloc._onReportRoom, web reportRoom)', doc: (r) => ({ roomId: 'rf-x', reporterId: r, reason: 'Spam', description: '', status: 'pending', timestamp: { __ts: true } }) },
	{ name: 'user (UserService.reportUser)', doc: (r) => ({ targetId: 'someone', type: 'user', reporterId: r, reason: 'Spam', status: 'pending', timestamp: { __ts: true } }) },
	{ name: 'tutor (SpeakService.reportTutor)', doc: (r) => ({ targetId: 'tutor', type: 'tutor_profile', reporterId: r, reason: 'Spam', status: 'pending', timestamp: { __ts: true } }) },
	{ name: 'content (CommunityLessonsService.reportContent, web reportContent)', doc: (r) => ({ reporterId: r, contentId: 'p1', contentType: 'forum_post', reason: 'Spam', description: '', status: 'pending', createdAt: { __ts: true } }) }
];
/** A raw create in `reports` (POST, auto id) judged by the rules; `{__ts: true}` is a timestamp. */
async function createReport(data: Record<string, unknown>, user: U): Promise<number> {
	const value = (v: unknown) => (v && typeof v === 'object' && '__ts' in v ? { timestampValue: new Date().toISOString() } : enc(v));
	const res = await fetch(`${REST}/reports`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', Authorization: `Bearer ${await idTokenOf(user.email)}` },
		body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, x]) => [k, value(x)])) })
	});
	return res.status;
}

describe('live room leftovers against the real rules', () => {
	it('reporting a room writes the ReportRoomEvent document; only admins can read reports', async () => {
		const { b, guest } = await roomWithGuest('rf-report');
		const before = new Set(await adminList('reports'));
		await b.reportRoom({ roomId: 'rf-report', reporterId: guest.uid, reason: 'Abusive Language', description: 'shouting' });
		const added = (await adminList('reports')).filter((id) => !before.has(id));
		expect(added).toHaveLength(1);
		const raw = await fetch(`${REST}/reports/${added[0]}`, { headers: { Authorization: 'Bearer owner' } }).then((r) => r.json());
		expect(Object.keys(raw.fields).sort()).toEqual(['description', 'reason', 'reporterId', 'roomId', 'status', 'timestamp']);
		expect(raw.fields.timestamp).toHaveProperty('timestampValue');
		expect(await adminGet(`reports/${added[0]}`)).toMatchObject({ roomId: 'rf-report', reporterId: guest.uid, reason: 'Abusive Language', description: 'shouting', status: 'pending' });
		const read = await fetch(`${REST}/reports/${added[0]}`, { headers: { Authorization: `Bearer ${await idTokenOf(guest.email)}` } });
		expect(read.status).toBe(403);
	});
	it.runIf(!ROOMS_PATCHED)('current rules: a report of any kind may name anybody as the reporter (only a signed-in person is required)', async () => {
		const { guest, host } = await roomWithGuest('rf-report2');
		for (const kind of REPORT_KINDS) expect(await createReport(kind.doc(host.uid), guest), kind.name).toBe(200);
	});
	it.runIf(ROOMS_PATCHED)('with the patch: every kind of report is refused in somebody else\'s name and accepted in my own', async () => {
		const { b, guest, host } = await roomWithGuest('rf-report3');
		for (const kind of REPORT_KINDS) {
			expect(await createReport(kind.doc(host.uid), guest), `${kind.name}, forged`).toBe(403);
			expect(await createReport(kind.doc(guest.uid), guest), `${kind.name}, own`).toBe(200);
		}
		const noReporter = { ...REPORT_KINDS[0].doc(guest.uid) } as Record<string, unknown>;
		delete noReporter.reporterId;
		expect(await createReport(noReporter, guest)).toBe(403);
		// the web's own writers go through
		await b.reportRoom({ roomId: 'rf-report3', reporterId: guest.uid, reason: 'Spam', description: '' });
		expect(await denied(b.reportRoom({ roomId: 'rf-report3', reporterId: host.uid, reason: 'Spam', description: '' }))).toBe('permission-denied');
		const before = (await adminList('reports')).length;
		await b.reportContent({ reporterId: guest.uid, contentId: 'p1', contentType: 'forum_post', reason: 'Spam', description: '' });
		expect((await adminList('reports')).length).toBe(before + 1);
	});
	it('step A: joining removes my stale entry from another room (my own entry only, as a normal leave)', async () => {
		const { b, guest } = await roomWithGuest('rf-stale');
		await b.leaveRoom('rf-stale', guest.uid);
		expect(((await adminGet('rooms/rf-stale'))?.members as Array<{ uid: string }>).map((m) => m.uid)).not.toContain(guest.uid);
	});
});

// The holes that backend-patches/firestore-rules-rooms.patch closes, asserted as they are with the current rules.
describe.runIf(CURRENT)('live rooms: holes in the current rules (fixed by firestore-rules-rooms.patch)', () => {
	it('any member can remove another member (Flutter apps then leave the call: "You have been kicked.")', async () => {
		const { host, guest } = await roomWithGuest('rf-hole1');
		const now = (await adminGet('rooms/rf-hole1'))!;
		const withoutHost = (now.members as Array<{ uid: string }>).filter((m) => m.uid !== host.uid);
		expect(await forge('rooms/rf-hole1', { members: withoutHost, memberCount: withoutHost.length }, guest)).toBe(200);
	});
	it('any member can rewrite another entry, or add a request in somebody else\'s name', async () => {
		const { host, guest } = await roomWithGuest('rf-hole2');
		const now = (await adminGet('rooms/rf-hole2'))!;
		const renamed = (now.members as Array<Record<string, unknown>>).map((m) => (m.uid === host.uid ? { ...m, displayName: 'Scammer' } : m));
		expect(await forge('rooms/rf-hole2', { members: renamed }, guest)).toBe(200);
		expect(await forge('rooms/rf-hole2', { youtubeRequests: [youtubeRequest(host.uid, 'https://youtu.be/x', 1)] }, guest)).toBe(200);
		expect(await forge('rooms/rf-hole2', { joinRequests: [{ uid: 'someone-else', displayName: 'X', avatarUrl: null, timestamp: 1 }] }, guest)).toBe(200);
	});
	it('a room made by the app (null request lists) refuses every member\'s first board or video request', async () => {
		const host = await signedInUser('rf-null-h', 'Host');
		const guest = await signedInUser('rf-null-g', 'Guest');
		await adminSet('rooms/rf-null', { ...(doc('rf-null', host) as Record<string, never>), boardRequests: null, youtubeRequests: null, members: [member(host), member(guest)] as never, memberCount: 2 });
		const b = await backend();
		await as(guest);
		expect(await denied(b.updateRoom('rf-null', {}, { union: { boardRequests: [guest.uid] } }))).toBe('permission-denied');
		expect(await denied(b.updateRoom('rf-null', {}, { union: { youtubeRequests: [youtubeRequest(guest.uid, 'https://youtu.be/x', 1)] } }))).toBe('permission-denied');
	});
});

describe.runIf(ROOMS_PATCHED)('live rooms with firestore-rules-rooms.patch', () => {
	it('a member can no longer remove or rewrite somebody else, nor join as a host', async () => {
		const { b, host, guest } = await roomWithGuest('rp-1');
		const now = (await adminGet('rooms/rp-1'))!;
		const withoutHost = (now.members as Array<{ uid: string }>).filter((m) => m.uid !== host.uid);
		expect(await forge('rooms/rp-1', { members: withoutHost, memberCount: withoutHost.length }, guest)).toBe(403);
		const renamed = (now.members as Array<Record<string, unknown>>).map((m) => (m.uid === host.uid ? { ...m, displayName: 'Scammer' } : m));
		expect(await forge('rooms/rp-1', { members: renamed }, guest)).toBe(403);
		// swapping somebody out for myself (same size) is refused too
		const other = await signedInUser('rp-1-o', 'Other');
		const swapped = (now.members as Array<Record<string, unknown>>).map((m) => (m.uid === guest.uid ? member(other) : m));
		expect(await forge('rooms/rp-1', { members: swapped, memberCount: swapped.length }, other)).toBe(403);
		const asHost = [...(now.members as unknown[]), { ...member(other), isHost: true }];
		expect(await forge('rooms/rp-1', { members: asHost, memberCount: asHost.length }, other)).toBe(403);
		// the normal join and leave of the app still work, also with an entry the web would have shown differently
		await as(other);
		await b.joinRoom('rp-1', member(other, 'Other'));
		expect((await adminGet('rooms/rp-1'))?.memberCount).toBe(3);
		await b.leaveRoom('rp-1', other.uid);
		expect((await adminGet('rooms/rp-1'))?.memberCount).toBe(2);
		// the host still kicks
		await as(host);
		await b.kickFromRoom('rp-1', guest.uid);
		expect((await adminGet('rooms/rp-1'))?.memberCount).toBe(1);
	});
	it('requests: only my own, and null lists work', async () => {
		const host = await signedInUser('rp-2-h', 'Host');
		const guest = await signedInUser('rp-2-g', 'Guest');
		await adminSet('rooms/rp-2', { ...(doc('rp-2', host) as Record<string, never>), boardRequests: null, youtubeRequests: null, members: [member(host), member(guest)] as never, memberCount: 2, bannedUserIds: [guest.uid], joinRequests: [] });
		const b = await backend();
		await as(guest);
		await b.updateRoom('rp-2', {}, { union: { boardRequests: [guest.uid] } });
		const mine = youtubeRequest(guest.uid, 'https://youtu.be/x', 1);
		await b.updateRoom('rp-2', {}, { union: { youtubeRequests: [mine] } });
		expect(await forge('rooms/rp-2', { youtubeRequests: [mine, youtubeRequest(host.uid, 'https://youtu.be/y', 2)] }, guest)).toBe(403);
		await b.updateRoom('rp-2', {}, { remove: { youtubeRequests: [mine] } });
		// a banned person asks to come back in their own name only
		await b.requestRejoin('rp-2', { uid: guest.uid, displayName: 'Guest', avatarUrl: null, timestamp: 3 });
		expect(await forge('rooms/rp-2', { joinRequests: [{ uid: guest.uid, displayName: 'Guest', avatarUrl: null, timestamp: 3 }, { uid: 'x', displayName: 'X', avatarUrl: null, timestamp: 4 }] }, guest)).toBe(403);
		expect(await adminGet('rooms/rp-2')).toMatchObject({ boardRequests: [guest.uid], youtubeRequests: [], joinRequests: [{ uid: guest.uid }] });
	});
	it('closing the page still removes my entry', async () => {
		const { b, guest } = await roomWithGuest('rp-3');
		const mine = ((await adminGet('rooms/rp-3'))!.members as Array<Record<string, unknown>>).find((m) => m.uid === guest.uid)!;
		b.leaveRoomOnUnload('rp-3', mine, await idTokenOf(guest.email));
		await expect.poll(async () => (await adminGet('rooms/rp-3'))?.memberCount).toBe(1);
	});
});
