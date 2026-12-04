import { describe, expect, it } from 'vitest';
import { accessCodeOk, CREATE_LEVELS, seatLimit, UNLIMITED_SEATS, blockedFromRoom, chatPayload, grantBoardUpdate, joinCheck, joinUpdate, kickUpdate, leaveUpdate, liveSpeakingEvidence, myYoutubeRequest, newRoomDoc, parseChatPayload, parseRoom, participantName, needsPassword, passwordOk, playYoutubeUpdate, resolveRejoinUpdate, roomCardModel, roomFeature, roomInfoUpdate, shortRoomId, stopFeatureUpdate, storedMember, visibleRooms, youtubeLinkProblem, youtubeRequest, youtubeSync, youtubeSyncUpdate } from '../../src/lib/domain/rooms';

const NOW = 1_800_000_000_000;
const room = (id: string, o: Record<string, unknown> = {}) => parseRoom(id, { hostId: 'h', title: 'Talk', language: 'French', level: 'A2', memberCount: 1, maxMembers: 3, hostName: 'Hana', members: [{ uid: 'h', displayName: 'Hana', joinedAt: NOW, isHost: true, xp: 10.7 }], createdAt: NOW, ...o }, NOW);

describe('rooms', () => {
	it('parses like ChatRoom.fromMap: defaults, int or Timestamp times, https avatars', () => {
		expect(parseRoom('x', {}, NOW)).toMatchObject({ language: 'English', level: 'Any', maxMembers: 5, memberCount: 0, members: [], createdAt: NOW, roomType: 'audio' });
		expect(parseRoom('x', { createdAt: { seconds: 5, nanoseconds: 0 }, members: [null, { uid: 'a', xp: 3.9, avatarUrl: 'http://x' }] }, NOW)).toMatchObject({ createdAt: 5000, members: [{ uid: 'a', xp: 3, avatarUrl: null }] });
	});
	it('short ids use the unambiguous alphabet', () => {
		const id = shortRoomId(5, (() => { let i = 0; return () => ((i++ * 7) % 31) / 31; })());
		expect(id).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{5}$/);
		expect(shortRoomId(6)).toHaveLength(6);
	});
	it('the new room document is the Flutter shape', () => {
		const d = newRoomDoc({ id: 'abcde', hostId: 'h', hostName: 'Hana', hostAvatarUrl: null, xp: 4, title: ' Chat ', description: ' ', language: 'French', level: 'A1', maxMembers: 4, password: ' pw ', now: NOW });
		expect(d).toMatchObject({ id: 'abcde', hostId: 'h', title: 'Chat', description: null, memberCount: 1, isPaid: true, hasPassword: true, liveKitRoomId: 'abcde', createdAt: NOW, expireAt: NOW + 86_400_000, roomType: 'audio', joinRequests: [], bannedUserIds: [] });
		expect(d).not.toHaveProperty('password'); // the code is never published
		expect((d.members as unknown[])[0]).toEqual({ uid: 'h', displayName: 'Hana', avatarUrl: null, joinedAt: NOW, isHost: true, xp: 4 });
		expect(newRoomDoc({ id: 'a', hostId: 'h', hostName: null, hostAvatarUrl: null, xp: 0, title: 't', description: '', language: 'x', level: 'Any', maxMembers: 2, password: '' }).isPaid).toBe(false);
	});
	it('the public list hides ghosts, private and tutor rooms; filters by search, level and paid', () => {
		const rooms = [room('a'), room('ghost', { memberCount: 0, createdAt: NOW - 3 * 3600_000 }), room('p', { isPrivate: true }), room('t', { roomType: 'tutor_session' }), room('b', { title: 'Cooking', hostName: 'Zed', level: 'B1', password: 'x', isPaid: true })];
		expect(visibleRooms(rooms, {}, NOW).map((r) => r.id)).toEqual(['a', 'b']);
		expect(visibleRooms(rooms, { query: 'zed' }, NOW).map((r) => r.id)).toEqual(['b']);
		expect(visibleRooms(rooms, { level: 'A2' }, NOW).map((r) => r.id)).toEqual(['a']);
		expect(visibleRooms(rooms, { paid: 'Free' }, NOW).map((r) => r.id)).toEqual(['a']);
		expect(visibleRooms(rooms, { paid: 'Paid' }, NOW).map((r) => r.id)).toEqual(['b']);
		expect(visibleRooms(rooms, { blocked: [rooms[0].hostId] }, NOW).map((r) => r.id)).not.toContain('a');
		expect(visibleRooms(rooms, { blocked: ['nobody'] }, NOW).map((r) => r.id)).toEqual(['a', 'b']);
	});
	it('join checks: banned, full, password, blocks', () => {
		const r = room('a', { bannedUserIds: ['bad'], memberCount: 3, members: [{ uid: 'h' }, { uid: 'm2' }, { uid: 'm3' }] });
		expect(joinCheck(r, 'bad')).toBe('banned');
		expect(joinCheck(r, 'new')).toBe('full');
		expect(joinCheck(r, 'm2')).toBe('ok');
		// legacy rooms: the code is in the document and checked here; new rooms: the server checks it
		expect(passwordOk(room('p', { isPaid: true, password: 'pw' }), 'pw')).toBe(true);
		expect(passwordOk(room('p', { isPaid: true, password: 'pw' }), 'no')).toBe(false);
		expect(passwordOk(room('p', { hasPassword: true }), 'anything')).toBe(true);
		expect(needsPassword(room('p', { hasPassword: true }))).toBe(true);
		expect(needsPassword(room('p', { password: 'pw' }))).toBe(true);
		expect(needsPassword(room('p', { isPaid: true }))).toBe(false); // not isPaid
		expect(needsPassword(room('p'))).toBe(false);
		expect(blockedFromRoom(r, 'me', ['h'], [])).toBe(true);
		expect(blockedFromRoom(r, 'me', [], ['me'])).toBe(true);
		expect(blockedFromRoom(r, 'h', ['h'], ['h'])).toBe(false);
		expect(blockedFromRoom(r, 'me', [], [])).toBe(false);
	});
	it('join, leave, kick and rejoin updates', () => {
		const me = { uid: 'u', displayName: 'U', avatarUrl: null, joinedAt: NOW, isHost: false, xp: 2 };
		const data = { members: [{ uid: 'h', isHost: true, joinedAt: NOW }], bannedUserIds: ['bad'], joinRequests: [{ uid: 'bad', displayName: 'B' }, { uid: 'z' }] };
		const j = joinUpdate(data, me)!;
		expect(j.memberCount).toBe(2);
		expect(joinUpdate({ members: j.members }, me)).toBeNull();
		expect(() => joinUpdate(data, { ...me, uid: 'bad' })).toThrow('BANNED_USER');
		expect(leaveUpdate({ members: j.members }, 'u')).toMatchObject({ memberCount: 1 });
		expect(leaveUpdate(data, 'nobody')).toBeNull();
		expect(kickUpdate({ members: j.members, bannedUserIds: [] }, 'u')).toMatchObject({ memberCount: 1, bannedUserIds: ['u'] });
		expect(kickUpdate(data, 'ghost').bannedUserIds).toEqual(['bad', 'ghost']);
		expect(resolveRejoinUpdate(data, 'bad', true)).toEqual({ joinRequests: [{ uid: 'z' }], bannedUserIds: [] });
		expect(resolveRejoinUpdate(data, 'bad', false)).toEqual({ joinRequests: [{ uid: 'z' }] });
	});
	it('names come from the room record; the identity is never shown', () => {
		const members = [{ uid: 'a', displayName: 'Ann', avatarUrl: null, joinedAt: 0, isHost: false, xp: null }];
		expect(participantName(members, 'a', 'fake')).toBe('Ann');
		expect(participantName(members, 'b', 'Bea')).toBe('Bea');
		expect(participantName(members, 'b', 'b')).toBe('Guest');
	});
	it('chat payloads: the sender is the LiveKit participant, the name the room record', () => {
		const members = [{ uid: 'a', displayName: 'Ann', avatarUrl: null, joinedAt: 0, isHost: false, xp: null }];
		const bytes = chatPayload({ id: 'm1', text: 'hi', senderId: 'spoof', senderName: 'Boss', createdAt: 5 });
		expect(parseChatPayload(bytes, 'a', members, 9)).toEqual({ id: 'm1', senderId: 'a', senderName: 'Ann', text: 'hi', createdAt: 5 });
		expect(parseChatPayload(bytes, 'z', members, 9)?.senderName).toBe('Boss');
		expect(parseChatPayload(new TextEncoder().encode('nope'), 'a', members)).toBeNull();
		expect(parseChatPayload(chatPayload({ id: 'm', text: '', senderId: 'a', senderName: 'x', createdAt: 1 }), 'a', members)).toBeNull();
	});
});

describe('room features, lock, rename and leaving', () => {
	it('parses the feature fields like ChatRoom.fromMap', () => {
		const r = room('f', { activeFeature: 'youtube', activeFeatureData: 'https://youtu.be/abc', activeFeatureState: { status: 'paused', position: 42, updatedAt: 7 }, boardRequests: ['x', 3], youtubeRequests: [{ userId: 'x', url: 'u', timestamp: 1 }, null], spotlightedUserId: 'h' });
		expect(r).toMatchObject({ activeFeature: 'youtube', activeFeatureData: 'https://youtu.be/abc', activeFeatureState: { status: 'paused', position: 42, updatedAt: 7 }, boardRequests: ['x'], youtubeRequests: [{ userId: 'x', url: 'u', timestamp: 1 }], spotlightedUserId: 'h', isActive: true });
		expect(room('n')).toMatchObject({ activeFeature: null, activeFeatureState: null, boardRequests: [], youtubeRequests: [] });
		expect(roomFeature(r)).toBe('youtube');
		expect(roomFeature(room('w', { activeFeature: 'whiteboard' }))).toBe('whiteboard');
		expect(roomFeature(room('o', { activeFeature: 'none' }))).toBe('none');
		expect(roomFeature(room('o', { activeFeature: 'other' }))).toBe('none');
		// RequestRejoinEvent writes `timestamp`
		expect(room('j', { joinRequests: [{ uid: 'a', displayName: 'A', timestamp: 9 }] }).joinRequests[0].requestedAt).toBe(9);
	});
	it('new rooms have empty request lists (null cannot be read as a list by the rules)', () => {
		const d = newRoomDoc({ id: 'a', hostId: 'h', hostName: null, hostAvatarUrl: null, xp: 0, title: 't', description: '', language: 'x', level: 'Any', maxMembers: 2, password: '' });
		expect(d).toMatchObject({ boardRequests: [], youtubeRequests: [], isPrivate: false });
	});
	it('rename: trimmed, an empty topic is refused', () => {
		expect(roomInfoUpdate('  New  ', ' d ')).toEqual({ title: 'New', description: 'd' });
		expect(roomInfoUpdate('   ', 'd')).toBeNull();
		expect(roomInfoUpdate('x'.repeat(150), '')?.title).toHaveLength(100);
	});
	it('board and YouTube events write what RoomBloc writes', () => {
		expect(grantBoardUpdate('u')).toEqual({ fields: { activeFeature: 'whiteboard', activeFeatureData: 'u' }, remove: { boardRequests: ['u'] } });
		expect(stopFeatureUpdate()).toEqual({ activeFeature: 'none', activeFeatureData: null });
		expect(playYoutubeUpdate('https://youtu.be/x', 5)).toEqual({ activeFeature: 'youtube', activeFeatureData: 'https://youtu.be/x', activeFeatureState: { status: 'playing', position: 0, updatedAt: 5 } });
		expect(youtubeSyncUpdate('paused', 12.9, 6)).toEqual({ activeFeatureState: { status: 'paused', position: 12, updatedAt: 6 } });
		expect(Number.isInteger(youtubeSyncUpdate('playing', 0.4).activeFeatureState.position)).toBe(true); // Flutter reads it `as int?`
		expect(youtubeRequest('u', 'https://youtu.be/x', 3)).toEqual({ userId: 'u', url: 'https://youtu.be/x', timestamp: 3 });
		const r = room('y', { youtubeRequests: [{ userId: 'a', url: 'u1', timestamp: 1 }, { userId: 'b', url: 'u2', timestamp: 2 }] });
		expect(myYoutubeRequest(r, 'b')).toEqual({ userId: 'b', url: 'u2', timestamp: 2 });
		expect(myYoutubeRequest(r, 'c')).toBeNull();
		expect(youtubeLinkProblem(' ')).toBe('empty');
		expect(youtubeLinkProblem('https://vimeo.com/1')).toBe('invalid');
		expect(youtubeLinkProblem('https://youtu.be/dQw4w9WgXcQ')).toBeNull();
	});
	it('YouTube sync: follow play and pause, seek when more than 2 s apart, count the time since the host acted', () => {
		const st = (status: string, position: number, updatedAt: number) => ({ status, position, updatedAt });
		expect(youtubeSync(st('paused', 30, 0), { playing: true, time: 30 }, 99_000)).toEqual({ pause: true });
		expect(youtubeSync(st('paused', 30, 0), { playing: false, time: 31.5 }, 99_000)).toBeNull();
		expect(youtubeSync(st('paused', 30, 0), { playing: false, time: 40 }, 99_000)).toEqual({ seek: 30 });
		expect(youtubeSync(st('playing', 10, 1000), { playing: false, time: 10 }, 1000)).toEqual({ play: true });
		// 60 s after the host pressed play at 10 s, the video should be at 70 s
		expect(youtubeSync(st('playing', 10, 1000), { playing: true, time: 12 }, 61_000)).toEqual({ seek: 70 });
		expect(youtubeSync(st('playing', 10, 1000), { playing: true, time: 69 }, 61_000)).toBeNull();
		// a host clock ahead of mine does not move backwards
		expect(youtubeSync(st('playing', 10, 99_000), { playing: true, time: 10 }, 1000)).toBeNull();
		expect(youtubeSync(null, { playing: true, time: 0 })).toBeNull();
		expect(youtubeSync({ status: 'playing', position: null, updatedAt: 1 }, { playing: true, time: 0 })).toBeNull();
	});
	it('join and leave change only my own entry; the others stay exactly as stored', () => {
		const odd = { uid: 'o', displayName: 'O', avatarUrl: 'http://not-https', joinedAt: { seconds: 5, nanoseconds: 0 }, isHost: false, xp: 2 };
		const data = { members: [odd], bannedUserIds: [] };
		const me = { uid: 'me', displayName: 'Me', avatarUrl: null, joinedAt: 1, isHost: false, xp: 0 };
		expect(joinUpdate(data, me)?.members).toEqual([odd, me]);
		expect(leaveUpdate({ members: [odd, me] }, 'me')?.members).toEqual([odd]);
		expect(kickUpdate({ members: [odd, me] }, 'o').members).toEqual([me]);
		expect(storedMember({ members: [odd, me] }, 'o')).toBe(odd);
		expect(storedMember({ members: [odd] }, 'me')).toBeNull();
	});
	it('20 seconds of speaking or more record spoken production (RoomGlobalManager.leaveRoom)', () => {
		expect(liveSpeakingEvidence({ userId: 'u', language: 'fr', roomId: 'r', title: 'T', level: 'A1', spokenSeconds: 19 })).toBeNull();
		expect(liveSpeakingEvidence({ userId: 'u', language: 'fr', roomId: 'r', title: 'T', level: 'A1', spokenSeconds: 90 })).toEqual({
			userId: 'u', language: 'fr', ability: 'spokenProduction', score: 0.53, reliability: 0.35, source: 'live_speaking_room', sourceId: 'r',
			description: 'Spoke for about 2 minute(s) in “T”', taskId: 'participate_live_conversation', metadata: { spokenSeconds: 90, roomLevel: 'A1' }
		});
		expect(liveSpeakingEvidence({ userId: 'u', language: 'fr', roomId: 'r', title: 'T', level: 'A1', spokenSeconds: 99_999 })?.score).toBe(0.7);
	});
});

describe('room leftovers: report, other rooms, live statistics', async () => {
	const { roomReport, otherRoomsWithMe, liveStats, ROOM_REPORT_REASONS } = await import('../../src/lib/domain/rooms');
	it('a report has the ReportRoomEvent fields, Flutter reasons in English', () => {
		expect(ROOM_REPORT_REASONS).toEqual(['Spam', 'Abusive Language', 'Inappropriate Content', 'Other']);
		expect(roomReport('r1', 'u1', 'Spam', '  loud music  ')).toEqual({ roomId: 'r1', reporterId: 'u1', reason: 'Spam', description: 'loud music' });
		expect(roomReport('r1', 'u1', 'Other', 'x'.repeat(3000)).description).toHaveLength(2000);
	});
	it('step A: the other rooms that still have my entry', () => {
		const rooms = [
			{ id: 'a', data: { members: [{ uid: 'me' }, { uid: 'x' }] } },
			{ id: 'b', data: { members: [{ uid: 'x' }] } },
			{ id: 'c', data: { members: [{ uid: 'me' }] } },
			{ id: 'd', data: { members: null } }
		];
		expect(otherRoomsWithMe(rooms, 'me', 'c')).toEqual(['a']);
	});
	it('live statistics use real numbers only', () => {
		expect(liveStats({ memberCount: 2, inCall: 3, messages: 4, joinedAt: 0, spokenSeconds: 61.7, now: 125_000 })).toEqual({ inRoom: 3, messages: 4, minutes: 2, spokenSeconds: 61 });
		expect(liveStats({ memberCount: 1, inCall: 0, messages: 0, joinedAt: null, spokenSeconds: 0 }).minutes).toBe(0);
	});
});

describe('isLiveLimitError (the Flutter join error check)', async () => {
	const { isLiveLimitError } = await import('../../src/lib/features/rooms/token');
	it('matches "limit exceeded" and "connectexception" in any case, and nothing else', () => {
		expect(isLiveLimitError(new Error('Participant LIMIT EXCEEDED'))).toBe(true);
		expect(isLiveLimitError('ConnectException: failed')).toBe(true);
		expect(isLiveLimitError(Object.assign(new Error('x'), { name: 'ConnectException' }))).toBe(true);
		expect(isLiveLimitError(new Error('Server Error (500)'))).toBe(false);
		expect(isLiveLimitError(null)).toBe(false);
	});
});

describe('room card model (RoomCard.build)', () => {
	const mem = (uid: string, host = false) => ({ uid, displayName: uid, joinedAt: NOW, isHost: host, xp: 1 });
	it('puts the host first, pads to the places, and counts the larger of members and memberCount', () => {
		const m = roomCardModel(room('a', { memberCount: 5, maxMembers: 6, members: [mem('x'), mem('h', true)] }), 'u');
		expect(m.count).toBe(5);
		expect(m.cells.map((c) => c.kind)).toEqual(['member', 'member', 'empty', 'empty', 'empty', 'empty']);
		expect(m.cells[0]).toMatchObject({ kind: 'member', isHost: true });
	});
	it('caps at 10 places and shows +N in the last one when more than 10 are in; 50 is Unlimited', () => {
		const m = roomCardModel(room('a', { memberCount: 14, maxMembers: 50, members: Array.from({ length: 12 }, (_, i) => mem(`m${i}`)) }), 'u');
		expect(m.cells).toHaveLength(10);
		expect(m.cells[9]).toEqual({ kind: 'others', count: 5 });
		expect(m.unlimited).toBe(true);
		expect(roomCardModel(room('a', { maxMembers: 20 }), 'u').unlimited).toBe(false);
	});
	it('join states: full, banned first, the host and members still enter a full room, in-call wins', () => {
		const full = { memberCount: 3, maxMembers: 3, members: [mem('h', true), mem('a'), mem('b')] };
		expect(roomCardModel(room('a', full), 'u').join).toBe('full');
		expect(roomCardModel(room('a', full), 'a').join).toBe('join');
		expect(roomCardModel(room('a', full), 'h').join).toBe('join');
		expect(roomCardModel(room('a', { bannedUserIds: ['u'] }), 'u').join).toBe('banned');
		expect(roomCardModel(room('a', full), '').join).toBe('full');
		expect(roomCardModel(room('a', {}), 'u', true).join).toBe('in-call');
	});
});

describe('creating a room (CreateRoomSheet, read back by the app)', () => {
	const doc = (o: Record<string, unknown> = {}) => newRoomDoc({ id: 'abcde', hostId: 'h', hostName: 'Hana', hostAvatarUrl: null, xp: 4, title: 'Talk', description: '', language: 'French', level: 'Beginner', maxMembers: seatLimit(false, 3), password: '', now: NOW, ...o });
	it('a web-created room parses back with the fields the app reads', () => {
		const r = parseRoom('abcde', doc({ language: 'German', level: 'Advanced', maxMembers: seatLimit(true, 3), password: '4821' }), NOW);
		expect(r).toMatchObject({ language: 'German', level: 'Advanced', maxMembers: 50, memberCount: 1, isPaid: true, hasPassword: true, password: null, hostId: 'h', roomType: 'audio', isActive: true });
		expect(r.members).toEqual([{ uid: 'h', displayName: 'Hana', avatarUrl: null, joinedAt: NOW, isHost: true, xp: 4 }]);
		expect(roomCardModel(r, 'x').unlimited).toBe(true);
	});
	it('level, seat limit and access code rules', () => {
		expect(CREATE_LEVELS).toEqual(['Beginner', 'Intermediate', 'Advanced', 'Native']);
		expect(seatLimit(false, 8)).toBe(8);
		expect(seatLimit(false, 99)).toBe(20);
		expect(seatLimit(false, 1)).toBe(2);
		expect(seatLimit(false, NaN)).toBe(3);
		expect(seatLimit(true, 5)).toBe(UNLIMITED_SEATS);
		expect(['1234', ' 0001 '].map(accessCodeOk)).toEqual([true, true]);
		expect(['123', '12345', 'abcd', '12 4', ''].map(accessCodeOk)).toEqual([false, false, false, false, false]);
	});
	it('without a code the room is free and has no secret flag', () => {
		expect(doc()).toMatchObject({ isPaid: false, hasPassword: false, maxMembers: 3 });
	});
});
