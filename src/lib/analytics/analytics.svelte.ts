// The full half of analytics, loaded on first interaction: follows the session's uid, applies the remote opt-out,
// installs the Firebase sender for signed-in batches and exposes the consent switch. Web-vitals collection is kept
// but disabled (ENABLE_WEB_VITALS) until the backend accepts such rows.
import { browser } from '$app/environment';
import { getBackend } from '../firebase/backend';
import { session } from '../state/session.svelte';
import { ENABLE_WEB_VITALS, setSignedInSender, startLite } from './lite';
import type { Journal } from './journal';

let wired = false;

class AnalyticsState {
	enabled = $state(true);
}
export const analyticsState = new AnalyticsState();

export function startAnalytics(): Journal | null {
	if (!browser) return null;
	const j = startLite();
	if (!j) return null;
	analyticsState.enabled = j.enabled;
	if (wired) return j;
	wired = true;
	setSignedInSender(async (id, payload) => (await getBackend()).sendAnalyticsBatch(id, payload));
	// This module loads on the first interaction (or when the page is hidden): flush what has been queued so far.
	void j.flush();
	if (ENABLE_WEB_VITALS) void trackWebVitals(j);
	// Follow the session: uid changes tag later batches, and a remote opt-out switches tracking off here.
	$effect.root(() => {
		$effect(() => {
			if (session.status === 'unknown') return;
			const uid = session.status === 'signed-in' ? (session.user?.uid ?? '') : '';
			j.onAuth(uid);
			if (uid) void getBackend().then((b) => b.getAnalyticsEnabled(uid)).then((v) => j.applyRemotePreference(v)).then(() => (analyticsState.enabled = j.enabled));
		});
	});
	return j;
}

export async function setAnalyticsEnabled(value: boolean): Promise<void> {
	const j = startAnalytics();
	if (!j) return;
	await j.setEnabled(value);
	analyticsState.enabled = j.enabled;
}

/** Disabled by default. When enabled, rows are `webVital` with detail LCP|INP|CLS (value ms, CLS x1000). */
async function trackWebVitals(j: Journal): Promise<void> {
	try {
		const { onLCP, onINP, onCLS } = await import('web-vitals');
		const send = (name: string, value: number) => j.record('webVital' as never, { detail: name, value: name === 'CLS' ? value * 1000 : value });
		onLCP((m) => send('LCP', m.value));
		onINP((m) => send('INP', m.value));
		onCLS((m) => send('CLS', m.value));
	} catch {
		// vitals are best effort
	}
}
