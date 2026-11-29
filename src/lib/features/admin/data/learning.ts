// "Learning" tab (push_notifications_tab.dart, NotificationsTab): a learning opportunity saved into ONE learner's System Notifications.
// Flutter does not send a push from this tab (no send-push call, no secret): it checks that users/{uid} exists, then adds this document to
// users/{uid}/notifications. The web writes the same document. This file is the only place in the web that knows its shape.
import type { Backend } from '$lib/firebase/backend';
import { SAFE_DOC_ID } from '$lib/domain/admin-writes';

type Store = Pick<Backend, 'adminGetDoc' | 'adminWrite'>;

export const TITLE_MAX = 65;
export const MESSAGE_MAX = 178;

export interface Opportunity {
	userId: string;
	title: string;
	message: string;
	destination: string;
}
export type OpportunityErrors = Partial<Record<keyof Opportunity, string>>;

/** _validateDestination, plus a lesson id the app can open (Flutter accepts any `/lesson/...` text). */
export function destinationError(value: string): string | null {
	const d = value.trim();
	if (d === '' || /^[a-z][a-z0-9+.-]*:/i.test(d) || d.startsWith('//')) return 'Enter an in-app destination.';
	const path = d.split(/[?#]/)[0];
	if (path === '/progress') return null;
	if (/^\/lesson\/[A-Za-z0-9_-]{1,128}$/.test(path)) return null;
	return 'Use a lesson or progress page.';
}

export function validateOpportunity(o: Opportunity): OpportunityErrors {
	const e: OpportunityErrors = {};
	const uid = o.userId.trim();
	if (!uid) e.userId = 'Enter a user ID';
	else if (!SAFE_DOC_ID.test(uid)) e.userId = 'This is not a user ID.';
	const title = o.title.trim();
	if (!title) e.title = 'Enter a title';
	else if (title.length > TITLE_MAX) e.title = `At most ${TITLE_MAX} characters.`;
	const message = o.message.trim();
	if (!message) e.message = 'Enter a message';
	else if (message.length > MESSAGE_MAX) e.message = `At most ${MESSAGE_MAX} characters.`;
	const d = destinationError(o.destination);
	if (d) e.destination = d;
	return e;
}

/** The document Flutter's _save adds (timestamp is the server time). */
export function opportunityDoc(o: Opportunity): Record<string, unknown> {
	return {
		type: 'tip',
		title: o.title.trim(),
		message: o.message.trim(),
		timestamp: { $serverTimestamp: true },
		isRead: false,
		actionUrl: o.destination.trim(),
		data: { source: 'admin', learningOpportunity: true }
	};
}

export type SaveResult = { ok: true } | { ok: false; message: string };

export async function saveOpportunity(store: Store, o: Opportunity): Promise<SaveResult> {
	if (Object.keys(validateOpportunity(o)).length) return { ok: false, message: 'Check the form.' };
	const uid = o.userId.trim();
	try {
		if (!(await store.adminGetDoc(`users/${uid}`))) return { ok: false, message: 'No user was found with that ID.' };
		await store.adminWrite([{ op: 'add', path: `users/${uid}/notifications`, data: opportunityDoc(o) }]);
		return { ok: true };
	} catch (e) {
		const code = (e as { code?: string })?.code;
		return { ok: false, message: code === 'permission-denied' ? 'Could not save: an administrator account is required.' : 'Could not save the learning opportunity.' };
	}
}
