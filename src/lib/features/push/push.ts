// Push alerts on the web: PushTokenService (web branch) and PushOptInService. Loaded lazily (Settings, the signed-in home, sign out).
// `users/{uid}.notificationsEnabled` gates sending on the server, so it is only true when this browser has a registered token.
import { getBackend } from '$lib/firebase/backend';
import { session } from '$lib/state/session.svelte';
import { browserPrefs } from '$lib/storage/prefs';
import { writeProfile } from '../home/home-actions';

export const askedKey = (uid: string) => `push_opt_in_asked_${uid}`;
const asked = (uid: string) => browserPrefs().getBool(askedKey(uid)) === true;
const markAsked = (uid: string) => browserPrefs().setBool(askedKey(uid), true);

export const pushSupported = async (): Promise<boolean> => (await getBackend()).pushSupported().catch(() => false);

/** Gets this browser's token and sends it to the server (register-push). False when there is no token. */
async function saveToken(): Promise<boolean> {
	const b = await getBackend();
	const token = await b.pushToken();
	if (!token) return false;
	await b.pushRegisterToken(token);
	return true;
}

/** PushTokenService.register: asks for permission (once), then saves the token. Never throws. */
export async function registerPush(): Promise<boolean> {
	try {
		const b = await getBackend();
		if ((await b.pushRequestPermission()) !== 'granted') return false;
		return await saveToken();
	} catch {
		return false;
	}
}

/** PushTokenService.refreshWebToken: with permission already given, saves the (possibly new) token. The JS SDK has no refresh event, so this runs when the home opens. */
export async function refreshPush(): Promise<boolean> {
	try {
		const b = await getBackend();
		return (await b.pushPermission()) === 'granted' && (await saveToken());
	} catch {
		return false;
	}
}

/** PushTokenService.unregister: remove-push for this browser's token, then deleteToken. Never throws. */
export async function unregisterPush(): Promise<void> {
	try {
		const b = await getBackend();
		if ((await b.pushPermission()) !== 'granted') return;
		const token = await b.pushToken();
		if (!token) return;
		try {
			await b.pushRemoveToken(token);
		} finally {
			await b.pushDeleteToken();
		}
	} catch {
		// the server drops stale tokens itself
	}
}

/** PushOptInService.apply: returns whether push ended up on; the profile only changes when it did (or when turning off). */
export async function applyPush(enable: boolean): Promise<boolean> {
	const uid = session.user?.uid;
	if (!uid) return false;
	const enabled = enable ? await registerPush() : false;
	if (!enable) await unregisterPush();
	markAsked(uid);
	if (session.user?.uid !== uid) return false;
	if (enable && !enabled) return false;
	await writeProfile({ notificationsEnabled: enabled });
	return enabled;
}

/** What the home does when it opens: refresh the token of people who are on. Returns true when the "Stay on track" dialog should be offered. */
export async function onHomeOpened(): Promise<boolean> {
	const uid = session.user?.uid;
	if (!uid || !session.profile) return false;
	const on = session.profile.doc?.notificationsEnabled === true;
	if (!on && asked(uid)) return false;
	if (!(await pushSupported())) return false;
	if (on && (await refreshPush())) return false;
	return !asked(uid);
}

export const dismissPrompt = () => {
	const uid = session.user?.uid;
	if (uid) markAsked(uid);
};

/** Sign out: remove this browser's token while the person is still signed in, never for longer than `ms`, never throwing. */
export async function unregisterForSignOut(ms = 4000): Promise<void> {
	await Promise.race([unregisterPush(), new Promise<void>((r) => setTimeout(r, ms))]);
}
