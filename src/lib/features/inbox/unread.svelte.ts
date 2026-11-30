// The unread conversation count (PrivateChatService.getUnreadMessageCount) for the Inbox tab badge: one listener while the person is signed in.
import { ACTIVITY_TYPES, SYSTEM_TYPES } from '../../domain/notifications';
import { parseConversation, unreadConversationCount } from '../../domain/chat';
import { getBackend } from '../../firebase/backend';
import { session } from '../../state/session.svelte';

class Unread {
	count = $state(0);
	/** Unread Activity and System notifications (a dot on the Inbox tab when there are no unread chats). */
	notifications = $state(0);
	private stop: (() => void) | null = null;
	private stopNotes: (() => void) | null = null;
	private uid = '';

	/** Idempotent: starts (or restarts for another account) the listener; stops it when signed out. */
	sync(): void {
		const uid = session.status === 'signed-in' ? (session.user?.uid ?? '') : '';
		if (uid === this.uid) return;
		this.stop?.();
		this.stopNotes?.();
		this.stop = null;
		this.stopNotes = null;
		this.uid = uid;
		this.count = 0;
		this.notifications = 0;
		if (!uid) return;
		void getBackend().then((b) => {
			if (this.uid !== uid) return;
			this.stop = b.watchUnreadChats(
				uid,
				(docs) => {
					const blocked = Array.isArray(session.profile?.doc.blockedUsers) ? (session.profile!.doc.blockedUsers as string[]) : [];
					this.count = unreadConversationCount(docs.map((d) => parseConversation(d.id, d.data)), uid, blocked);
				},
				() => (this.count = 0)
			);
			this.stopNotes = b.watchUnreadNotificationCount(uid, [...ACTIVITY_TYPES, ...SYSTEM_TYPES], (n) => (this.notifications = n), () => (this.notifications = 0));
		});
	}
}
export const unread = new Unread();
