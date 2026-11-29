// The unread conversation count (PrivateChatService.getUnreadMessageCount) for the Inbox tab badge: one listener while the person is signed in.
import { parseConversation, unreadConversationCount } from '../../domain/chat';
import { getBackend } from '../../firebase/backend';
import { session } from '../../state/session.svelte';

class Unread {
	count = $state(0);
	private stop: (() => void) | null = null;
	private uid = '';

	/** Idempotent: starts (or restarts for another account) the listener; stops it when signed out. */
	sync(): void {
		const uid = session.status === 'signed-in' ? (session.user?.uid ?? '') : '';
		if (uid === this.uid) return;
		this.stop?.();
		this.stop = null;
		this.uid = uid;
		this.count = 0;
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
		});
	}
}
export const unread = new Unread();
