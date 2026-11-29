// The router redirect (app_router.dart:142-277) wired to the session. Lazy-loaded by the (app) layout, and only on
// the routes that need it, so lesson pages do not pay for it.
import { goto } from '$app/navigation';
import { FLUTTER_ORIGIN } from '../../config';
import { decideRedirect } from '../../domain/routing';
import { session } from '../../state/session.svelte';

const PENDING_ROOM_KEY = 'fluly_web.pending_room';
const readPending = () => {
	try {
		return sessionStorage.getItem(PENDING_ROOM_KEY);
	} catch {
		return null;
	}
};
const writePending = (v: string | null) => {
	try {
		if (v) sessionStorage.setItem(PENDING_ROOM_KEY, v);
		else sessionStorage.removeItem(PENDING_ROOM_KEY);
	} catch {
		// ignore
	}
};

export const GUARDED = /^\/(login|web-login|welcome|onboarding|home|library|vocabulary|profile|profile-details|edit_profile|complete-profile|settings|premium|progress|placement-test|playlist|quiz|leaderboard|journey|community|people|inbox|practice|speak|games|game-hub|admin|r)(\/|$)/;

/** Call from an effect that reads session.status / session.revision so it re-runs when they change. */
export function runGuard(path: string, search: string): void {
	void session.start();
	const status = session.status;
	void session.revision;
	if (status === 'unknown') return;
	const result = decideRedirect({
		path,
		search,
		status,
		onboardingComplete: session.onboardingComplete,
		hasGuestLanguage: session.hasGuestLanguage,
		pendingRoom: readPending(),
		wasLoggedIn: session.wasSignedIn,
		next: new URLSearchParams(search).get('next')
	});
	if (result.pendingRoom !== undefined) writePending(result.pendingRoom);
	if (result.clearPendingRoom) writePending(null);
	if (result.to === null) return;
	if (result.external) {
		location.replace(`${FLUTTER_ORIGIN}${result.to}`);
		return;
	}
	if (result.to === '/') {
		location.replace('/');
		return;
	}
	void goto(result.to, { replaceState: true });
}
