// Records that a signed-in person opened or returned to the app (ActivityHeartbeat.start/beat). Loaded after idle by the
// (app) layout; every failure is swallowed, analytics must never break the app.
import { getBackend } from '../../firebase/backend';
import { buildHeartbeat, decodeLastBeat, encodeLastBeat, HEARTBEAT_PREF_KEY, isHeartbeatDue } from '../../domain/activity-heartbeat';
import { i18n } from '../../state/i18n.svelte';
import { readSignedInHint } from '../../state/hint';
import { session } from '../../state/session.svelte';
import { browserPrefs } from '../../storage/prefs';

async function beat(): Promise<void> {
	const prefs = browserPrefs();
	let previous: string | null = null;
	try {
		const uid = session.user?.uid;
		if (session.status !== 'signed-in' || !uid) return;
		const now = new Date();
		previous = prefs.getString(HEARTBEAT_PREF_KEY);
		if (!isHeartbeatDue(now.getTime(), decodeLastBeat(previous), uid)) return;
		prefs.setString(HEARTBEAT_PREF_KEY, encodeLastBeat({ uid, atMs: now.getTime() }));
		const backend = await getBackend();
		await backend.recordActivity(uid, buildHeartbeat(now, i18n.locale));
	} catch {
		// Retry on the next trigger (Flutter resets its throttle).
		if (previous === null) prefs.remove(HEARTBEAT_PREF_KEY);
		else prefs.setString(HEARTBEAT_PREF_KEY, previous);
	}
}

let started = false;

/** Begin: beats on a signed-in session (start or sign-in) and when the tab becomes visible again. */
export function startActivityHeartbeat(): () => void {
	if (started) return () => {};
	started = true;
	// Someone with no signed-in hint is almost surely a guest: do not load Firebase Auth just for this.
	if (readSignedInHint()) void session.start();
	const stop = $effect.root(() => {
		$effect(() => {
			if (session.status === 'signed-in' && session.user) void beat();
		});
	});
	const visible = () => document.visibilityState === 'visible' && void beat();
	document.addEventListener('visibilitychange', visible);
	return () => {
		started = false;
		stop();
		document.removeEventListener('visibilitychange', visible);
	};
}
