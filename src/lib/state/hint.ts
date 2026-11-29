/** Non-sensitive hint (no uid, no token): the landing page and the lesson page read it. Written at sign-in, cleared when the session resolves to a guest. */
export const SIGNED_IN_HINT_KEY = 'fluly_web.signed_in';

export function readSignedInHint(): boolean {
	try {
		return localStorage.getItem(SIGNED_IN_HINT_KEY) === '1';
	} catch {
		return false;
	}
}

export function writeSignedInHint(on: boolean): void {
	try {
		if (on) localStorage.setItem(SIGNED_IN_HINT_KEY, '1');
		else localStorage.removeItem(SIGNED_IN_HINT_KEY);
	} catch {
		// private mode: the hint is a convenience only
	}
}
