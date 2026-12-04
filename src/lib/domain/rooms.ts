// ChatRoom / RoomMember (shared_models speak), RoomBloc's filtering and member list changes, ChatService messages, room_blocking.dart.
type Raw = Record<string, unknown>;

export interface RoomMember {
	uid: string;
	displayName: string | null;
	avatarUrl: string | null;
	joinedAt: number;
	isHost: boolean;
	xp: number | null;
}
export interface JoinRequest {
	uid: string;
	displayName: string;
	avatarUrl: string | null;
	requestedAt?: number;
}
export interface ChatRoom {
	id: string;
	hostId: string;
	title: string;
	description: string | null;
	language: string;
	level: string;
	memberCount: number;
	maxMembers: number;
	isPaid: boolean;
	/** New rooms: a hashed secret exists (rooms/{id}/private/secret) and the server checks the code. */
	hasPassword: boolean;
	/** Legacy rooms only: the code in the public document, checked here. */
	password: string | null;
	isPrivate: boolean;
	hostName: string | null;
	hostAvatarUrl: string | null;
	members: RoomMember[];
	createdAt: number;
	roomType: string;
	tags: string[];
	joinRequests: JoinRequest[];
	bannedUserIds: string[];
	isActive: boolean;
	/** The host's spotlight: everyone sees this participant full screen (ToggleSpotlightEvent). */
	spotlightedUserId: string | null;
	/** 'whiteboard' (data: the uid whose board is shown), 'youtube' (data: the video URL), anything else: none. */
	activeFeature: string | null;
	activeFeatureData: string | null;
	/** The host's YouTube sync state (SyncYouTubeStateEvent): whole seconds and the host's clock in ms. */
	activeFeatureState: { status: string | null; position: number | null; updatedAt: number | null } | null;
	/** uids asking to share their board. */
	boardRequests: string[];
	/** {userId, url, timestamp} as stored: the raw maps are kept, because a request is cancelled with arrayRemove of the exact map. */
	youtubeRequests: Raw[];
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const https = (v: unknown): string | null => (typeof v === 'string' && /^https:\/\//i.test(v) ? v : null);
/** Firestore Timestamp ({seconds}), an int of milliseconds, or the fallback (`parseDate` in ChatRoom.fromMap). */
function ms(v: unknown, fallback: number): number {
	if (typeof v === 'number') return v;
	if (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number') return (v as { seconds: number }).seconds * 1000;
	return fallback;
}

export function parseMember(m: unknown, now = Date.now()): RoomMember | null {
	if (!m || typeof m !== 'object') return null;
	const r = m as Raw;
	return { uid: str(r.uid) ?? '', displayName: str(r.displayName), avatarUrl: https(r.avatarUrl), joinedAt: ms(r.joinedAt, now), isHost: r.isHost === true, xp: typeof r.xp === 'number' ? Math.trunc(r.xp) : null };
}

export function parseRoom(id: string, m: Raw, now = Date.now()): ChatRoom {
	return {
		id,
		hostId: str(m.hostId) ?? '',
		title: str(m.title) ?? '',
		description: str(m.description),
		language: str(m.language) ?? 'English',
		level: str(m.level) ?? 'Any',
		memberCount: typeof m.memberCount === 'number' ? Math.trunc(m.memberCount) : 0,
		maxMembers: typeof m.maxMembers === 'number' ? Math.trunc(m.maxMembers) : 5,
		isPaid: m.isPaid === true,
		hasPassword: m.hasPassword === true,
		password: str(m.password),
		isPrivate: m.isPrivate === true,
		hostName: str(m.hostName),
		hostAvatarUrl: https(m.hostAvatarUrl),
		members: Array.isArray(m.members) ? m.members.map((x) => parseMember(x, now)).filter((x): x is RoomMember => x !== null) : [],
		createdAt: ms(m.createdAt, now),
		roomType: str(m.roomType) ?? 'audio',
		tags: Array.isArray(m.tags) ? m.tags.map(String) : [],
		joinRequests: Array.isArray(m.joinRequests) ? m.joinRequests.filter((x): x is Raw => !!x && typeof x === 'object').map((x) => ({ uid: str(x.uid) ?? '', displayName: str(x.displayName) ?? 'Guest', avatarUrl: https(x.avatarUrl), requestedAt: typeof x.timestamp === 'number' ? x.timestamp : typeof x.requestedAt === 'number' ? x.requestedAt : undefined })) : [],
		bannedUserIds: Array.isArray(m.bannedUserIds) ? m.bannedUserIds.map(String) : [],
		isActive: m.isActive !== false,
		spotlightedUserId: str(m.spotlightedUserId),
		activeFeature: str(m.activeFeature),
		activeFeatureData: str(m.activeFeatureData),
		activeFeatureState: parseFeatureState(m.activeFeatureState),
		boardRequests: Array.isArray(m.boardRequests) ? m.boardRequests.filter((x): x is string => typeof x === 'string') : [],
		youtubeRequests: Array.isArray(m.youtubeRequests) ? m.youtubeRequests.filter((x): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x)) : []
	};
}

function parseFeatureState(v: unknown): ChatRoom['activeFeatureState'] {
	if (!v || typeof v !== 'object') return null;
	const r = v as Raw;
	const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
	return { status: str(r.status), position: n(r.position), updatedAt: n(r.updatedAt) };
}

export function memberToMap(m: RoomMember): Raw {
	return { uid: m.uid, displayName: m.displayName, avatarUrl: m.avatarUrl, joinedAt: m.joinedAt, isHost: m.isHost, xp: m.xp };
}

const ID_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
/** ShortIdGenerator.generate; `random` is injected for tests. */
export function shortRoomId(length = 5, random: () => number = Math.random): string {
	let out = '';
	for (let i = 0; i < length; i++) out += ID_CHARS[Math.floor(random() * ID_CHARS.length)];
	return out;
}

/** Flutter's "Unlimited" member limit is stored as 50 (CreateRoomSheet: `_isUnlimited ? 50 : count`). */
export const UNLIMITED_SEATS = 50;
/** The levels a room is created with (CreateRoomSheet._levels; the stored `level` is this English word, which the app's level filter matches). */
export const CREATE_LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Native'] as const;
/** The list filter: the app's four levels, and the CEFR codes older web rooms were made with. */
export const LEVELS = ['Any', ...CREATE_LEVELS, 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
/** CreateRoomSheet's slider: 2 to 20 people, 3 to start; "Unlimited" is stored as 50 (UNLIMITED_SEATS). */
export const SEAT_RANGE = { min: 2, max: 20, start: 3 } as const;
/** A room's access code: exactly four digits (CreateRoomSheet: "Access code must be exactly 4 digits"). */
export const accessCodeOk = (code: string): boolean => /^\d{4}$/.test(code.trim());
/** The seat limit written to the room: Unlimited is 50, else the slider value kept within its range. */
export const seatLimit = (unlimited: boolean, n: number): number => (unlimited ? UNLIMITED_SEATS : Math.min(SEAT_RANGE.max, Math.max(SEAT_RANGE.min, Math.trunc(n) || SEAT_RANGE.start)));

/** CreateRoomEvent -> the document written by `createRoom` (ChatRoom.toMap; times are int milliseconds as Flutter writes them). */
export function newRoomDoc(a: { id: string; hostId: string; hostName: string | null; hostAvatarUrl: string | null; xp: number; title: string; description: string; language: string; level: string; maxMembers: number; password: string; now?: number }): Raw {
	const now = a.now ?? Date.now();
	const password = a.password.trim();
	return {
		id: a.id,
		hostId: a.hostId,
		title: a.title.trim(),
		description: a.description.trim() || null,
		language: a.language,
		level: a.level,
		memberCount: 1,
		maxMembers: a.maxMembers,
		isPaid: password !== '',
		entryPrice: null,
		isPrivate: false,
		// the code itself is never published: its hash goes to rooms/{id}/private/secret in the same batch
		hasPassword: password !== '',
		hostName: a.hostName,
		hostAvatarUrl: a.hostAvatarUrl,
		liveKitRoomId: a.id,
		createdAt: now,
		expireAt: now + 24 * 3600_000,
		lastUpdatedAt: null,
		members: [memberToMap({ uid: a.hostId, displayName: a.hostName, avatarUrl: a.hostAvatarUrl, joinedAt: now, isHost: true, xp: a.xp })],
		tags: [],
		roomType: 'audio',
		isActive: true,
		spotlightedUserId: null,
		activeFeature: null,
		activeFeatureData: null,
		activeFeatureState: null,
		// Flutter writes null here, which the current rules cannot read as a list, so a guest's first request is refused (see
		// backend-patches/firestore-rules-rooms.patch). Empty lists parse the same in Flutter.
		boardRequests: [],
		youtubeRequests: [],
		joinRequests: [],
		bannedUserIds: []
	};
}

/** The public list: no ghost rooms (empty and older than 2 hours), no private or tutor rooms, none hosted by someone I blocked, search by title or host, level and paid filters. */
export function visibleRooms(rooms: ChatRoom[], f: { query?: string; level?: string; paid?: 'Free' | 'Paid' | ''; blocked?: string[] }, now = Date.now()): ChatRoom[] {
	const q = (f.query ?? '').trim().toLowerCase();
	return rooms.filter((r) => {
		if (r.memberCount === 0 && r.createdAt < now - 2 * 3600_000) return false;
		if (r.isPrivate || r.roomType === 'tutor_session') return false;
		if (f.blocked?.includes(r.hostId)) return false;
		if (q && !r.title.toLowerCase().includes(q) && !(r.hostName ?? '').toLowerCase().includes(q)) return false;
		if (f.level && f.level !== 'Any' && r.level !== f.level) return false;
		if (f.paid && r.isPaid !== (f.paid !== 'Free')) return false;
		return true;
	});
}

export const isUnlimited = (max: number): boolean => max >= UNLIMITED_SEATS;

export type CardCell = { kind: 'member'; member: RoomMember; isHost: boolean } | { kind: 'others'; count: number } | { kind: 'empty' };
export type CardJoin = 'join' | 'full' | 'banned' | 'in-call';
/**
 * RoomCard.build: the host first, the count is the larger of the member list and `memberCount`, up to 10 grid cells (5 per row): members, then
 * empty places, and "+N" in the last cell when more than 10 are in. "Join and talk" when there is room (or I am the host or already in), "Room Full"
 * otherwise, "Banned (Request Entry)" when banned; the web adds "in-call" for the room whose call I am already in.
 */
export function roomCardModel(room: ChatRoom, me: string, inCall = false): { count: number; max: number; unlimited: boolean; full: boolean; cells: CardCell[]; join: CardJoin; isHost: boolean } {
	const members = [...room.members].sort((a, b) => (a.uid === room.hostId ? -1 : b.uid === room.hostId ? 1 : 0));
	const count = Math.max(members.length, room.memberCount);
	const slots = Math.min(10, room.maxMembers);
	const others = count > 10;
	const cells: CardCell[] = [];
	for (let i = 0; i < slots; i++) {
		if (others && i === 9) cells.push({ kind: 'others', count: count - 9 });
		else if (i < members.length) cells.push({ kind: 'member', member: members[i], isHost: members[i].uid === room.hostId });
		else cells.push({ kind: 'empty' });
	}
	const isHost = !!me && me === room.hostId;
	const canEnter = count < room.maxMembers || isHost || (!!me && members.some((m) => m.uid === me));
	const banned = !!me && room.bannedUserIds.includes(me);
	return { count, max: room.maxMembers, unlimited: isUnlimited(room.maxMembers), full: count >= room.maxMembers, cells, isHost, join: inCall ? 'in-call' : banned ? 'banned' : canEnter ? 'join' : 'full' };
}

export type JoinCheck = 'ok' | 'banned' | 'full';
export function joinCheck(room: ChatRoom, uid: string): JoinCheck {
	if (room.bannedUserIds.includes(uid)) return 'banned';
	if (!room.members.some((m) => m.uid === uid) && Math.max(room.members.length, room.memberCount) >= room.maxMembers) return 'full';
	return 'ok';
}

/** Whether joining asks for a code: new rooms say so with `hasPassword`, legacy rooms have the code in the document. Not `isPaid`. */
export const needsPassword = (room: ChatRoom): boolean => room.hasPassword || (room.password ?? '') !== '';
/** The local check, for legacy rooms only (the server checks new ones). */
export const passwordOk = (room: ChatRoom, typed: string): boolean => (room.password ?? '') === '' || room.password === typed;

/** `ensureCanJoinRoom`: the host and the person joining may not have blocked each other. */
export function blockedFromRoom(room: ChatRoom, me: string, myBlocks: string[], hostBlocks: string[]): boolean {
	if (room.hostId === me) return false;
	return myBlocks.includes(room.hostId) || hostBlocks.includes(me);
}

const rawMembers = (data: Raw): unknown[] => (Array.isArray(data.members) ? data.members : []);
const uidOf = (m: unknown): string | null => (m && typeof m === 'object' ? str((m as Raw).uid) : null);

/**
 * The transaction body of `_onJoinRoom`: add me when absent; throws 'BANNED_USER' when banned. Returns the changed fields, or null when nothing changes.
 * The other entries are written back exactly as stored (Flutter re-serialises them, which gives the same maps for entries it wrote), so the
 * write changes only my own entry (see backend-patches/firestore-rules-rooms.patch).
 */
export function joinUpdate(data: Raw, me: RoomMember): { members: unknown[]; memberCount: number } | null {
	const banned = Array.isArray(data.bannedUserIds) ? data.bannedUserIds.map(String) : [];
	if (banned.includes(me.uid)) throw new Error('BANNED_USER');
	const members = rawMembers(data);
	if (members.some((m) => uidOf(m) === me.uid)) return null;
	const next = [...members, memberToMap(me)];
	return { members: next, memberCount: next.length };
}

/** `_onLeaveRoom` / `_removeUserFromRoomFirestore`: only my entry goes, the others stay as stored. */
export function leaveUpdate(data: Raw, uid: string): { members: unknown[]; memberCount: number } | null {
	const members = rawMembers(data);
	const left = members.filter((m) => uidOf(m) !== uid);
	return left.length < members.length ? { members: left, memberCount: left.length } : null;
}

/** My entry as stored in the room document (the exact map, for an arrayRemove when the page closes), or null. */
export function storedMember(data: Raw, uid: string): Raw | null {
	const m = rawMembers(data).find((x) => uidOf(x) === uid);
	return m && typeof m === 'object' ? (m as Raw) : null;
}

/** `_onKickUser`: removes the member and adds them to the ban list (even when not found). */
export function kickUpdate(data: Raw, uid: string): { members: unknown[]; memberCount: number; bannedUserIds: string[] } {
	const members = rawMembers(data).filter((m) => uidOf(m) !== uid);
	const banned = Array.isArray(data.bannedUserIds) ? data.bannedUserIds.map(String) : [];
	if (!banned.includes(uid)) banned.push(uid);
	return { members, memberCount: members.length, bannedUserIds: banned };
}

/** `_onApproveRejoin`: unban and drop the request. `_onDenyRejoin`: only drop the request. */
export function resolveRejoinUpdate(data: Raw, uid: string, approve: boolean): { joinRequests: Raw[]; bannedUserIds?: string[] } {
	const requests = (Array.isArray(data.joinRequests) ? data.joinRequests : []).filter((r): r is Raw => !!r && typeof r === 'object').filter((r) => r.uid !== uid);
	if (!approve) return { joinRequests: requests };
	return { joinRequests: requests, bannedUserIds: (Array.isArray(data.bannedUserIds) ? data.bannedUserIds.map(String) : []).filter((x) => x !== uid) };
}

/** `participantDisplayName`: the room record first (names in LiveKit can be faked), never the identity itself. */
export function participantName(members: RoomMember[], identity: string, name: string, guest = 'Guest'): string {
	const m = members.find((x) => x.uid === identity)?.displayName;
	if (m) return m;
	return name && name !== identity ? name : guest;
}

export interface RoomChatMessage {
	id: string;
	senderId: string;
	senderName: string;
	text: string;
	createdAt: number;
}
/** ChatService payload: {id, text, senderId, senderName, createdAt} on data topic 'chat'. The sender is the participant that sent it. */
export function parseChatPayload(bytes: Uint8Array, senderIdentity: string | undefined, members: RoomMember[], now = Date.now()): RoomChatMessage | null {
	try {
		const p = JSON.parse(new TextDecoder().decode(bytes)) as Raw;
		const sender = senderIdentity ?? str(p.senderId) ?? 'unknown';
		const name = members.find((m) => m.uid === sender)?.displayName ?? str(p.senderName) ?? 'User';
		const text = str(p.text) ?? '';
		if (!text) return null;
		return { id: str(p.id) ?? `${sender}-${now}`, senderId: sender, senderName: name, text: text.slice(0, 1000), createdAt: typeof p.createdAt === 'number' ? p.createdAt : now };
	} catch {
		return null;
	}
}
export function chatPayload(a: { id: string; text: string; senderId: string; senderName: string; createdAt: number }): Uint8Array {
	return new TextEncoder().encode(JSON.stringify(a));
}

// ---- room features (RoomGlobalManager.syncFromFirestore, RoomBloc feature events) ----
export type RoomFeature = 'none' | 'whiteboard' | 'youtube';
/** syncFromFirestore: 'whiteboard' and 'youtube' are features, every other value is none. */
export const roomFeature = (r: ChatRoom): RoomFeature => (r.activeFeature === 'whiteboard' ? 'whiteboard' : r.activeFeature === 'youtube' ? 'youtube' : 'none');

/** UpdateRoomInfoEvent: {title, description}. Flutter writes the fields as typed; the web trims them and refuses an empty topic (as creating a room does). */
export function roomInfoUpdate(title: string, description: string): { title: string; description: string } | null {
	const t = title.trim().slice(0, 100);
	return t ? { title: t, description: description.trim().slice(0, 500) } : null;
}

/** GrantBoardAccessEvent: the board of `uid` is shown to everyone (the host's "My Board" grants it to the host). */
export const grantBoardUpdate = (uid: string) => ({ fields: { activeFeature: 'whiteboard', activeFeatureData: uid }, remove: { boardRequests: [uid] } });
/** StopBoardSharingEvent / StopYouTubeEvent */
export const stopFeatureUpdate = () => ({ activeFeature: 'none', activeFeatureData: null });

/** YouTubeInputDialog._submit: the same two checks. */
export function youtubeLinkProblem(text: string): 'empty' | 'invalid' | null {
	const t = text.trim();
	if (!t) return 'empty';
	if (!t.includes('youtube.com') && !t.includes('youtu.be')) return 'invalid';
	return null;
}
/** RequestYouTubeAccessEvent: the map that goes into `youtubeRequests` (arrayUnion). */
export const youtubeRequest = (userId: string, url: string, now = Date.now()): Raw => ({ userId, url, timestamp: now });
/** The person's own request as stored (cancelled with arrayRemove of this exact map), or null. */
export const myYoutubeRequest = (r: ChatRoom, uid: string): Raw | null => r.youtubeRequests.find((q) => q.userId === uid) ?? null;
/** PlayYouTubeVideoEvent: the video, and the sync state reset to playing at 0 (so the new video does not seek to the old one's time). */
export const playYoutubeUpdate = (url: string, now = Date.now()) => ({ activeFeature: 'youtube', activeFeatureData: url, activeFeatureState: { status: 'playing', position: 0, updatedAt: now } });
/** SyncYouTubeStateEvent. `position` is whole seconds: Flutter reads it with `as int?`, so a fraction would break its players. */
export const youtubeSyncUpdate = (status: 'playing' | 'paused', seconds: number, now = Date.now()) => ({ activeFeatureState: { status, position: Math.max(0, Math.floor(seconds)), updatedAt: now } });

/**
 * SharedYouTubePlayer._syncWithHost, for people who are not the host: follow the host's play or pause, and seek when more than 2 seconds apart.
 * Difference: while playing, the host's position is moved forward by the time since `updatedAt` (Flutter compares with the position of the host's
 * last action, so a late joiner starts where the host last pressed a button). Returns null when nothing has to change.
 */
export function youtubeSync(state: ChatRoom['activeFeatureState'], local: { playing: boolean; time: number }, now = Date.now()): { play?: true; pause?: true; seek?: number } | null {
	if (!state || (state.status !== 'playing' && state.status !== 'paused') || state.position === null) return null;
	const elapsed = state.status === 'playing' && state.updatedAt !== null ? Math.min(Math.max(0, now - state.updatedAt) / 1000, 6 * 3600) : 0;
	const target = state.position + elapsed;
	const out: { play?: true; pause?: true; seek?: number } = {};
	if (state.status === 'paused' && local.playing) out.pause = true;
	if (state.status === 'playing' && !local.playing) out.play = true;
	if (Math.abs(target - local.time) > 2) out.seek = Math.floor(target);
	return Object.keys(out).length ? out : null;
}

/** RoomGlobalManager.leaveRoom: 20 seconds or more with the microphone on records spoken production evidence. */
export function liveSpeakingEvidence(a: { userId: string; language: string; roomId: string; title: string; level: string; spokenSeconds: number }) {
	if (a.spokenSeconds < 20) return null;
	return {
		userId: a.userId,
		language: a.language,
		ability: 'spokenProduction' as const,
		score: Math.min(0.7, Math.max(0.5, 0.5 + a.spokenSeconds / 3000)),
		reliability: 0.35,
		source: 'live_speaking_room',
		sourceId: a.roomId,
		description: `Spoke for about ${Math.ceil(a.spokenSeconds / 60)} minute(s) in “${a.title}”`,
		taskId: 'participate_live_conversation',
		metadata: { spokenSeconds: a.spokenSeconds, roomLevel: a.level }
	};
}

// ---- leftovers of the room menu: report, other rooms, live statistics ----
/** ReportDialogStack's reasons (the stored `reason` is this English text, as in Flutter). */
export const ROOM_REPORT_REASONS = ['Spam', 'Abusive Language', 'Inappropriate Content', 'Other'] as const;
export type RoomReportReason = (typeof ROOM_REPORT_REASONS)[number];

/** The ReportRoomEvent fields (RoomBloc adds `timestamp` and `status`). The description is optional, trimmed and kept below 2000 characters. */
export function roomReport(roomId: string, reporterId: string, reason: RoomReportReason, description: string) {
	return { roomId, reporterId, reason, description: description.trim().slice(0, 2000) };
}

/** _onJoinRoom step A: the rooms of the list, other than the one I join, that still have my entry (a tab closed without leaving, another device). */
export function otherRoomsWithMe(rooms: Array<{ id: string; data: Raw }>, uid: string, joining: string): string[] {
	return rooms.filter((r) => r.id !== joining && rawMembers(r.data).some((m) => uidOf(m) === uid)).map((r) => r.id);
}

/** LiveStatsView, with real numbers only (Flutter's "Total Views" 1.2k and "Diamonds Earned" 450 are fixed placeholders). */
export function liveStats(a: { memberCount: number; inCall: number; messages: number; joinedAt: number | null; spokenSeconds: number; now?: number }) {
	const now = a.now ?? Date.now();
	return { inRoom: Math.max(a.memberCount, a.inCall), messages: a.messages, minutes: a.joinedAt === null ? 0 : Math.max(0, Math.floor((now - a.joinedAt) / 60_000)), spokenSeconds: Math.max(0, Math.floor(a.spokenSeconds)) };
}
