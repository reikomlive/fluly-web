// The small always-present half of analytics (loaded with the (app) layout, about 2 KB): rows are queued in the shared
// localStorage keys and guest batches are sent with a keepalive REST fetch. Flush happens on the first interaction,
// when the page is hidden and on pagehide. Nothing here touches Firebase Auth or the Firestore SDK.
import { browser } from '$app/environment';
import { browserPrefs } from '../storage/prefs';
import { INSTALL_KEY, Journal, type AnalyticsEvent, type SendResult } from './journal';
import { sendGuestBatch } from './rest';

/** Web vitals rows are not sent: the backend's validRow drops unknown events (see ARCHITECTURE.md, analytics). */
export const ENABLE_WEB_VITALS = false;
/** Batch version string: the backend requires /^(unknown|[0-9][0-9A-Za-z.+-]{0,39})$/. */
export const ANALYTICS_VERSION = '1.0.0+web';

let journal: Journal | null = null;
/** Set by the full module once the Firebase backend is wanted: sends signed-in batches (and guests in e2e). */
let signedInSender: ((id: string, payload: Record<string, unknown>) => Promise<SendResult>) | null = null;
export function setSignedInSender(fn: typeof signedInSender): void {
	signedInSender = fn;
}

export function getJournal(): Journal | null {
	return journal;
}

export function startLite(): Journal | null {
	if (!browser) return null;
	if (journal) return journal;
	const prefs = browserPrefs();
	const existingInstall = prefs.getString(INSTALL_KEY) !== null;
	const j = new Journal({
		prefs,
		uuid: () => crypto.randomUUID(),
		now: () => Date.now(),
		version: ANALYTICS_VERSION,
		// Only reached when a signed-in person changes the choice, so the Firebase backend is loaded on demand.
		savePreference: async (uid, enabled) => (await (await import('../firebase/backend')).getBackend()).setAnalyticsEnabled(uid, enabled),
		send: async (id, payload) => {
			// e2e builds never reach the network: the fake backend records every batch and checks it against the rules.
			if (import.meta.env.MODE === 'e2e') return (await (await import('../firebase/backend')).getBackend()).sendAnalyticsBatch(id, payload);
			if (payload.uid === '') return sendGuestBatch(id, payload);
			// A signed-in batch needs the Firebase SDK: it stays queued until the full module has installed its sender.
			return signedInSender ? signedInSender(id, payload) : 'retry';
		}
	});
	journal = j;
	j.start({ existingInstall, uid: '' });
	j.record('foreground');
	const flush = () => void j.flush();
	setInterval(flush, 2 * 60 * 1000);
	document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? flush() : j.record('foreground')));
	addEventListener('pagehide', flush);
	// First interaction: flush what has been queued (the reader and the full module load alongside).
	const once = () => {
		for (const e of ['pointerdown', 'keydown', 'touchstart'] as const) document.removeEventListener(e, once, true);
		flush();
	};
	for (const e of ['pointerdown', 'keydown', 'touchstart'] as const) document.addEventListener(e, once, { capture: true, passive: true });
	if (import.meta.env.MODE === 'e2e') (window as unknown as { __flulyAnalytics: unknown }).__flulyAnalytics = { journal: j, flush: () => j.flush() };
	return j;
}

export function track(event: AnalyticsEvent, extra: { detail?: string; value?: number } = {}): void {
	startLite()?.record(event, extra);
}
