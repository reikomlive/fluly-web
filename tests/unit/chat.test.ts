import { describe, expect, it } from 'vitest';
import { chatId, followNewest, nearBottom, formatChatTime, hasBlocked, isWithBlockedUser, messageNotification, otherParticipant, parseConversation, parseMessage, rowUnread, startChatDoc, unreadConversationCount, visibleConversations } from '../../src/lib/domain/chat';

const conv = (id: string, o: Record<string, unknown> = {}) => parseConversation(id, { participants: id.split('_'), lastMessage: 'hi', lastMessageTime: { seconds: 1767225600, nanoseconds: 0 }, isRead: true, unreadCount: 0, participantData: Object.fromEntries(id.split('_').map((p) => [p, { name: `N-${p}`, photo: p === 'b' ? 'https://x/p.png' : 'http://x/q.png' }])), ...o });

describe('chat ids and parsing', () => {
	it('one id per pair, in sorted order', () => {
		expect(chatId('zed', 'amy')).toBe('amy_zed');
		expect(chatId('amy', 'zed')).toBe('amy_zed');
		expect(otherParticipant('amy_zed', 'amy')).toBe('zed');
	});
	it('PrivateConversation.fromMap defaults and https only photos', () => {
		const c = conv('a_b', { lastSenderId: 'a' });
		expect(c).toMatchObject({ id: 'a_b', lastMessage: 'hi', isRead: true, unreadCount: 0, lastSenderId: 'a' });
		expect(c.participantData.b.photo).toBe('https://x/p.png');
		expect(c.participantData.a.photo).toBeNull();
		expect(parseConversation('x_y', {})).toMatchObject({ participants: [], isRead: true, unreadCount: 0, lastMessage: '' });
		expect(parseMessage('m', { senderId: 'a', text: 'yo' })).toMatchObject({ isRead: false, text: 'yo' });
	});
});

describe('blocking and unread', () => {
	it('conversations with blocked people are hidden; the search matches the other person\'s name', () => {
		const all = [conv('a_b'), conv('a_c'), conv('a_d')];
		expect(isWithBlockedUser(['a', 'c'], 'a', ['c'])).toBe(true);
		expect(visibleConversations(all, 'a', ['c']).map((c) => c.id)).toEqual(['a_b', 'a_d']);
		expect(visibleConversations(all, 'a', [], 'n-d').map((c) => c.id)).toEqual(['a_d']);
		expect(visibleConversations(all, 'zzz', [])).toEqual([]);
		expect(hasBlocked({ blockedUsers: ['a'] }, 'a')).toBe(true);
		expect(hasBlocked({ blockedUsers: [] }, 'a')).toBe(false);
		expect(hasBlocked(null, 'a')).toBe(false);
	});
	it('unread count: unread, from the other person, not with a blocked person', () => {
		const u = [conv('a_b', { isRead: false, lastSenderId: 'b', unreadCount: 3 }), conv('a_c', { isRead: false, lastSenderId: 'c' }), conv('a_d', { isRead: false, lastSenderId: 'a' }), conv('a_e', { isRead: true, lastSenderId: 'e' })];
		expect(unreadConversationCount(u, 'a', ['c'])).toBe(1);
		expect(rowUnread(u[0], 'a')).toBe(3);
		expect(rowUnread(u[2], 'a')).toBe(0);
		expect(rowUnread(u[3], 'a')).toBe(0);
		expect(rowUnread(conv('a_f', { isRead: false, lastSenderId: 'f', unreadCount: 0 }), 'a')).toBe(1);
	});
});

describe('documents and times', () => {
	it('the first conversation document and the message notification', () => {
		const d = startChatDoc({ me: 'a', other: 'b', myName: 'Ana', otherName: 'Bo', myPhoto: null, otherPhoto: 'https://x/p.png' });
		expect(d).toEqual({ participants: ['a', 'b'], lastMessage: 'Started conversation', lastMessageTime: { $serverTimestamp: true }, lastSenderId: 'a', isRead: true, unreadCount: 0, participantData: { a: { name: 'Ana', photo: null }, b: { name: 'Bo', photo: 'https://x/p.png' } } });
		const n = messageNotification({ senderId: 'a', senderName: 'Ana', senderPhoto: null, chatId: 'a_b', text: 'x'.repeat(130), at: new Date('2026-03-01T10:00:00Z') });
		expect(n).toMatchObject({ type: 'message', title: 'Ana', isRead: false, actionUrl: null, timestamp: { $timestamp: '2026-03-01T10:00:00.000Z' }, data: { senderId: 'a', chatId: 'a_b' } });
		expect(n.message).toBe(`${'x'.repeat(120)}...`);
		expect((n.data as { messagePreview: string }).messagePreview).toHaveLength(130);
	});
	it('InboxScreen._formatTimestamp', () => {
		const now = new Date(2026, 2, 10, 15, 0);
		expect(formatChatTime(new Date(2026, 2, 10, 9, 5), now)).toBe('09:05');
		expect(formatChatTime(new Date(2026, 2, 9, 22, 0), now)).toBe('Yesterday');
		expect(formatChatTime(new Date(2026, 1, 1, 8, 0), now)).toBe('1/2/26');
	});
});

import { extractLessonId, extractRoomId, lessonShareLink, lessonShareText, shareTargets, type Conversation } from '../../src/lib/domain/chat';

describe('shared lessons and room links in messages', () => {
	it('finds the lesson id in every link form Flutter reads, and in the canonical web link', () => {
		for (const text of ['https://fluly.co/lesson/abc_1-2', 'see lingua-flowy.web.app/lesson/abc_1-2 now', 'Check out this lesson: T\n\nhttps://lingua-flowy.web.app/lesson/abc_1-2', 'HTTPS://FLULY.CO/lesson/abc_1-2', 'https://fluly.io/lesson/abc_1-2', 'fluly.io/lesson/abc_1-2?x=1']) {
			expect(extractLessonId(text), text).toBe('abc_1-2');
		}
		expect(extractLessonId('no link here')).toBeNull();
		expect(extractLessonId('https://example.com/lesson/abc')).toBeNull();
	});
	it('finds a room id in a link or a "Code:" line', () => {
		expect(extractRoomId('Join https://fluly.co/r/AB12c')).toBe('AB12c');
		expect(extractRoomId('fluly.web.app/r/room-9')).toBe('room-9');
		expect(extractRoomId('Room code\nCode: XY99')).toBe('XY99');
		expect(extractRoomId('https://fluly.io/r/ZZ1')).toBe('ZZ1');
		expect(extractRoomId('hello')).toBeNull();
	});
	it('the share text is what Flutter sends, with the canonical link, and reads back as the same lesson', () => {
		expect(lessonShareText('Le chat', 'l1')).toBe('Check out this lesson: Le chat\n\nhttps://fluly.io/lesson/l1');
		expect(extractLessonId(lessonShareText('Le chat', 'l1'))).toBe('l1');
		expect(lessonShareLink('a b')).toBe('https://fluly.io/lesson/a%20b');
	});
	it('share targets: the other person of the first 8 conversations, skipping blocked people', () => {
		const conv = (i: number): Conversation => ({ id: `me_p${i}`, participants: ['me', `p${i}`], lastMessage: '', lastMessageTime: new Date(0), lastSenderId: null, isRead: true, unreadCount: 0, participantData: { [`p${i}`]: { name: `Person ${i}`, photo: i === 1 ? 'https://p/1.png' : null } } });
		const all = Array.from({ length: 12 }, (_, i) => conv(i));
		const t = shareTargets(all, 'me', ['p2']);
		expect(t).toHaveLength(8);
		expect(t.map((x) => x.id)).not.toContain('p2');
		expect(t[1]).toEqual({ id: 'p1', chatId: 'me_p1', name: 'Person 1', photo: 'https://p/1.png' });
		expect(shareTargets([{ ...conv(0), participants: ['me'] }], 'me')).toEqual([]);
	});
});

describe('the message list follows the newest message', () => {
	it('is near the bottom within the slack', () => {
		expect(nearBottom(1000, 500, 400)).toBe(true); // 100 px from the end
		expect(nearBottom(1000, 400, 400)).toBe(false); // 200 px from the end
		expect(nearBottom(300, 0, 400)).toBe(true); // everything fits
	});
	it('jumps when opened or after I send, follows an arrival only near the end', () => {
		expect(followNewest({ opened: true, mine: false, near: false })).toBe(true);
		expect(followNewest({ opened: false, mine: true, near: false })).toBe(true);
		expect(followNewest({ opened: false, mine: false, near: true })).toBe(true);
		expect(followNewest({ opened: false, mine: false, near: false })).toBe(false);
	});
});
