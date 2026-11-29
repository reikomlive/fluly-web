import { describe, expect, it } from 'vitest';
import { chatId } from '../../src/lib/domain/chat';
import { adminGet, adminList, adminSet, backend, denied, idTokenOf, restWrite, signedInUser } from './helpers';

describe('private chats against the real rules', () => {
  it('start, send both ways, live inbox, unread list, mark read, notifications: the whole flow of PrivateChatService', async () => {
    const b = await backend();
    const ana = await signedInUser('chat-a', 'Ana');
    const id = (other: string) => chatId(ana.uid, other);
    await adminSet('users/chat-bob', { displayName: 'Bob', blockedUsers: [] });
    const cid = await b.startChat({ me: ana.uid, other: 'chat-bob', myName: 'Ana', otherName: 'Bob', myPhoto: null, otherPhoto: null });
    expect(cid).toBe(id('chat-bob'));
    expect(await b.startChat({ me: ana.uid, other: 'chat-bob', myName: 'Ana', otherName: 'Bob', myPhoto: null, otherPhoto: null })).toBe(cid); // the same chat
    expect(await adminGet(`private_chats/${cid}`)).toMatchObject({ participants: [ana.uid, 'chat-bob'], lastMessage: 'Started conversation', isRead: true, unreadCount: 0 });

    const inbox: string[][] = [];
    const stopInbox = b.watchInbox(ana.uid, (d) => inbox.push(d.map((x) => x.id)));
    expect(await b.sendChatMessage({ chatId: cid, senderId: ana.uid, text: '  Bonjour Bob  ', senderName: 'Ana', senderPhoto: null, otherName: 'Bob', otherPhoto: null })).toBe('sent');
    await expect.poll(() => inbox.at(-1)).toEqual([cid]);
    stopInbox();
    expect(await adminGet(`private_chats/${cid}`)).toMatchObject({ lastMessage: 'Bonjour Bob', lastSenderId: ana.uid, isRead: false, unreadCount: 1 });
    const msgs = await adminList(`private_chats/${cid}/messages`);
    expect(msgs).toHaveLength(1);
    expect(await adminGet(`private_chats/${cid}/messages/${msgs[0]}`)).toMatchObject({ senderId: ana.uid, text: 'Bonjour Bob', isRead: false });
    // the receiver's notification (users/{bob}/notifications): created by any signed-in user
    const notes = await adminList('users/chat-bob/notifications');
    expect(await adminGet(`users/chat-bob/notifications/${notes[0]}`)).toMatchObject({ type: 'message', title: 'Ana', message: 'Bonjour Bob', isRead: false, data: { senderId: ana.uid, chatId: cid } });

    // messages: listen with a limit, newest first
    const seen: number[] = [];
    const stopMsgs = b.watchMessages(cid, 1, (d) => seen.push(d.length));
    await expect.poll(() => seen.at(-1)).toBe(1);
    stopMsgs();

    // the other person's side: a reply from Bob (written as admin), then Ana sees it as unread
    await adminSet(`private_chats/${cid}`, { participants: [ana.uid, 'chat-bob'].sort(), lastMessage: 'Salut', lastMessageTime: new Date(), lastSenderId: 'chat-bob', isRead: false, unreadCount: 1, participantData: {} });
    await adminSet(`private_chats/${cid}/messages/reply1`, { senderId: 'chat-bob', text: 'Salut', createdAt: new Date(), isRead: false });
    const unread: string[][] = [];
    const stopUnread = b.watchUnreadChats(ana.uid, (d) => unread.push(d.map((x) => x.id)));
    await expect.poll(() => unread.at(-1)).toEqual([cid]);
    stopUnread();
    await b.markChatAsRead(cid, ana.uid);
    expect(await adminGet(`private_chats/${cid}`)).toMatchObject({ isRead: true, unreadCount: 0 });
    expect((await adminGet(`private_chats/${cid}/messages/reply1`))?.isRead).toBe(true);
    expect((await adminGet(`private_chats/${cid}/messages/${msgs[0]}`))?.isRead).toBe(false); // my own message is left alone
  });

  it('a person who blocked me is refused by the client check, and by the message create rule if the check is skipped', async () => {
    const b = await backend();
    const me = await signedInUser('chat-b');
    await adminSet('users/chat-eve', { displayName: 'Eve', blockedUsers: [me.uid] });
    const cid = chatId(me.uid, 'chat-eve');
    expect(await b.sendChatMessage({ chatId: cid, senderId: me.uid, text: 'hi', senderName: 'Me', senderPhoto: null, otherName: 'Eve', otherPhoto: null })).toBe('blocked');
    expect(await adminList(`private_chats/${cid}/messages`)).toEqual([]);
    const token = await idTokenOf(me.email);
    const res = await restWrite(`private_chats/${cid}/messages/forced`, { senderId: me.uid, text: 'hi', isRead: false }, token);
    expect(res.status).toBe(403);
  });

  it('other people\'s conversations cannot be read, listed or written', async () => {
    const b = await backend();
    const me = await signedInUser('chat-c');
    await adminSet('private_chats/zzz_yyy', { participants: ['zzz', 'yyy'], lastMessage: 'secret', lastMessageTime: new Date(), isRead: true });
    await adminSet('private_chats/zzz_yyy/messages/m1', { senderId: 'zzz', text: 'secret', createdAt: new Date(), isRead: true });
    const token = await idTokenOf(me.email);
    const base = `http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}/v1/projects/demo-fluly/databases/(default)/documents/private_chats/zzz_yyy`;
    expect((await fetch(base, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(403);
    expect((await fetch(`${base}/messages/m1`, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(403);
    expect(await denied(b.sendChatMessage({ chatId: 'zzz_yyy', senderId: me.uid, text: 'intrude', senderName: 'Me', senderPhoto: null, otherName: 'x', otherPhoto: null }))).toBe('permission-denied');
    expect((await adminGet('private_chats/zzz_yyy'))?.lastMessage).toBe('secret');
  });
});
