// PrivateChatService / PrivateConversation / PrivateMessage (shared_models chat, services/speak/private_chat_service.dart). Pure parts.
type Raw = Record<string, unknown>;

export interface Conversation {
	id: string;
	participants: string[];
	lastMessage: string;
	lastMessageTime: Date;
	lastSenderId: string | null;
	isRead: boolean;
	unreadCount: number;
	participantData: Record<string, { name: string; photo: string | null }>;
}
export interface Message {
	id: string;
	senderId: string;
	text: string;
	createdAt: Date;
	isRead: boolean;
}

const toDate = (v: unknown, fallback: Date): Date =>
	v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number' ? new Date((v as { seconds: number }).seconds * 1000) : fallback;
const https = (v: unknown): string | null => (typeof v === 'string' && /^https:\/\//i.test(v) ? v : null);

/** `_getChatId`: both ids sorted and joined, so a pair always has one conversation. */
export const chatId = (a: string, b: string): string => [a, b].sort().join('_');
export const otherParticipant = (id: string, me: string): string => id.split('_').find((x) => x !== me) ?? '';

export function parseConversation(id: string, m: Raw, now = new Date()): Conversation {
	const pd: Conversation['participantData'] = {};
	if (m.participantData && typeof m.participantData === 'object') {
		for (const [k, v] of Object.entries(m.participantData as Raw)) {
			const o = (v ?? {}) as Raw;
			pd[k] = { name: typeof o.name === 'string' && o.name !== '' ? o.name : 'User', photo: https(o.photo) };
		}
	}
	return {
		id,
		participants: Array.isArray(m.participants) ? m.participants.map(String) : [],
		lastMessage: typeof m.lastMessage === 'string' ? m.lastMessage : '',
		lastMessageTime: toDate(m.lastMessageTime, now),
		lastSenderId: typeof m.lastSenderId === 'string' ? m.lastSenderId : null,
		isRead: m.isRead === undefined ? true : m.isRead === true,
		unreadCount: typeof m.unreadCount === 'number' ? Math.trunc(m.unreadCount) : 0,
		participantData: pd
	};
}

export function parseMessage(id: string, m: Raw, now = new Date()): Message {
	return { id, senderId: typeof m.senderId === 'string' ? m.senderId : '', text: typeof m.text === 'string' ? m.text : '', createdAt: toDate(m.createdAt, now), isRead: m.isRead === true };
}

/** `isWithBlockedUser`: someone other than me in the conversation is blocked. */
export const isWithBlockedUser = (participants: readonly string[], me: string, blocked: readonly string[]): boolean => participants.some((p) => p !== me && blocked.includes(p));
/** `hasBlocked`: the other person's document lists me in `blockedUsers`. */
export const hasBlocked = (userDoc: Raw | null, userId: string): boolean => Array.isArray(userDoc?.blockedUsers) && (userDoc!.blockedUsers as unknown[]).includes(userId);

/** The inbox list: conversations with people I blocked are hidden; the search filters on the other person's name. */
export function visibleConversations(all: Conversation[], me: string, blocked: readonly string[], query = ''): Conversation[] {
	const q = query.trim().toLowerCase();
	return all
		.filter((c) => c.participants.includes(me) && !isWithBlockedUser(c.participants, me, blocked))
		.filter((c) => q === '' || (c.participantData[otherParticipant(c.id, me)]?.name ?? 'User').toLowerCase().includes(q));
}

/** `getUnreadMessageCount`: unread conversations (last message from someone else), without those with blocked people. */
export const unreadConversationCount = (unread: Conversation[], me: string, blocked: readonly string[]): number =>
	unread.filter((c) => !c.isRead && c.lastSenderId !== me && !isWithBlockedUser(c.participants, me, blocked)).length;

/** The unread badge of a row: unread and from the other person. */
export const rowUnread = (c: Conversation, me: string): number => (!c.isRead && c.lastSenderId !== me ? Math.max(1, c.unreadCount) : 0);

/** InboxScreen._formatTimestamp */
export function formatChatTime(t: Date, now = new Date()): string {
	const days = Math.floor((now.getTime() - t.getTime()) / 86400000);
	if (days === 0 && now.getDate() === t.getDate()) return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
	if (days === 0 || (days === 1 && now.getDate() !== t.getDate())) return 'Yesterday';
	return `${t.getDate()}/${t.getMonth() + 1}/${String(t.getFullYear()).slice(2)}`;
}

/** The parent document written when the first message is sent or a chat is started. */
export function startChatDoc(a: { me: string; other: string; myName: string; otherName: string; myPhoto: string | null; otherPhoto: string | null }): Raw {
	return {
		participants: [a.me, a.other],
		lastMessage: 'Started conversation',
		lastMessageTime: { $serverTimestamp: true },
		lastSenderId: a.me,
		isRead: true,
		unreadCount: 0,
		participantData: { [a.me]: { name: a.myName, photo: a.myPhoto }, [a.other]: { name: a.otherName, photo: a.otherPhoto } }
	};
}

/** The message notification of NotificationService.createMessageNotification (`users/{receiver}/notifications`). */
export function messageNotification(a: { senderId: string; senderName: string; senderPhoto: string | null; chatId: string; text: string; at: Date }): Raw {
	const preview = a.text.length > 120 ? `${a.text.slice(0, 120)}...` : a.text;
	return {
		type: 'message',
		title: a.senderName,
		message: preview,
		imageUrl: a.senderPhoto,
		timestamp: { $timestamp: a.at.toISOString() },
		isRead: false,
		actionUrl: null,
		data: { senderId: a.senderId, senderName: a.senderName, senderAvatar: a.senderPhoto, chatId: a.chatId, messagePreview: a.text }
	};
}

// ---- shared lessons and room links inside messages (PrivateChatScreen._extractLessonIdFromMessage / _extractRoomIdFromMessage, ShareInInboxBottomSheet) ----

/** Flutter's four lesson link patterns (fluly.co, lingua-flowy.web.app, with or without the scheme), plus the canonical fluly.io of the web. */
const LESSON_LINKS = [/https?:\/\/fluly\.co\/lesson\/([a-zA-Z0-9_-]+)/i, /https?:\/\/lingua-flowy\.web\.app\/lesson\/([a-zA-Z0-9_-]+)/i, /fluly\.co\/lesson\/([a-zA-Z0-9_-]+)/i, /lingua-flowy\.web\.app\/lesson\/([a-zA-Z0-9_-]+)/i, /(?:https?:\/\/)?(?:www\.)?fluly\.io\/lesson\/([a-zA-Z0-9_-]+)/i];
export function extractLessonId(text: string): string | null {
	for (const p of LESSON_LINKS) {
		const m = p.exec(text);
		if (m?.[1]) return m[1];
	}
	return null;
}

const ROOM_LINKS = [/https?:\/\/fluly\.co\/r\/([a-zA-Z0-9_-]+)/i, /https?:\/\/lingua-flowy\.web\.app\/r\/([a-zA-Z0-9_-]+)/i, /fluly\.co\/r\/([a-zA-Z0-9_-]+)/i, /fluly\.web\.app\/r\/([a-zA-Z0-9_-]+)/i, /(?:https?:\/\/)?(?:www\.)?fluly\.io\/r\/([a-zA-Z0-9_-]+)/i, /Code:\s*([a-zA-Z0-9_-]+)/i];
export function extractRoomId(text: string): string | null {
	for (const p of ROOM_LINKS) {
		const m = p.exec(text);
		if (m?.[1]) return m[1];
	}
	return null;
}

/** The link in a shared message: Flutter writes lingua-flowy.web.app, the web writes its canonical domain; both are read back. */
export const lessonShareLink = (lessonId: string): string => `https://fluly.io/lesson/${encodeURIComponent(lessonId)}`;
/** `_getShareText` */
export const lessonShareText = (title: string, lessonId: string): string => `Check out this lesson: ${title}\n\n${lessonShareLink(lessonId)}`;

/** The room invitation link; the web writes its canonical domain (Flutter writes lingua-flowy.web.app), both are read back by extractRoomId. */
export const roomShareLink = (roomId: string): string => `https://fluly.io/r/${encodeURIComponent(roomId)}`;
/** RoomCard._shareRoom: the text Flutter sends to a chat (English, as there). */
export const roomShareText = (room: { id: string; title: string; language: string }): string => `Join my ${room.language} class!\n\nRoom: ${room.title}\nCode: ${room.id}\nLink: ${roomShareLink(room.id)}`;

export interface ShareTarget {
	id: string;
	chatId: string;
	name: string;
	photo: string | null;
}
/** `_loadRecentChats`: the first 8 conversations as people to send to, the other participant each, skipping blocked people. */
export function shareTargets(conversations: readonly Conversation[], me: string, blocked: readonly string[] = []): ShareTarget[] {
	const out: ShareTarget[] = [];
	for (const c of conversations) {
		const other = c.participants.find((id) => id !== me) ?? '';
		if (other === '' || blocked.includes(other)) continue;
		const d = c.participantData[other];
		out.push({ id: other, chatId: c.id, name: d?.name || 'User', photo: d?.photo ?? null });
		if (out.length === 8) break;
	}
	return out;
}

/** Whether the message list was at (or within `slack` px of) its end: scrollHeight - scrollTop - clientHeight. */
export const nearBottom = (scrollHeight: number, scrollTop: number, clientHeight: number, slack = 120): boolean => scrollHeight - scrollTop - clientHeight <= slack;

/**
 * Whether the list should jump to its newest message: when a conversation opens, after I send, and when something arrives while the
 * reader is already near the end. Someone reading older messages is not pulled away.
 */
export const followNewest = (a: { opened: boolean; mine: boolean; near: boolean }): boolean => a.opened || a.mine || a.near;
