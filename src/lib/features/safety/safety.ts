// The signed-in person's block, unblock and report actions. The cached users/{uid} document changes first (as AuthBlockUser emits the
// changed user before it saves) and is restored when the write fails. Each action resolves true when it was saved.
import { blockFields, unblockFields } from '$lib/domain/safety';
import { getBackend } from '$lib/firebase/backend';
import { session } from '$lib/state/session.svelte';

export async function blockPerson(target: string): Promise<boolean> {
	const me = session.user?.uid;
	const doc = session.profile?.doc;
	if (!me || !doc) return false;
	const before = { blockedUsers: doc.blockedUsers, following: doc.following, friends: doc.friends };
	session.mergeProfileDoc(blockFields(doc, target));
	try {
		await (await getBackend()).blockUser(me, target);
		return true;
	} catch {
		session.mergeProfileDoc(before);
		return false;
	}
}

export async function unblockPerson(target: string): Promise<boolean> {
	const me = session.user?.uid;
	const doc = session.profile?.doc;
	if (!me || !doc) return false;
	const before = { blockedUsers: doc.blockedUsers };
	session.mergeProfileDoc(unblockFields(doc, target));
	try {
		await (await getBackend()).unblockUser(me, target);
		return true;
	} catch {
		session.mergeProfileDoc(before);
		return false;
	}
}

export async function reportPerson(target: string, reason: string): Promise<boolean> {
	const me = session.user?.uid;
	if (!me) return false;
	try {
		await (await getBackend()).reportUser(me, target, reason);
		return true;
	} catch {
		return false;
	}
}
