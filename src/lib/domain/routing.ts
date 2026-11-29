// Port of the router redirect rules in apps/fluly/lib/app_router.dart:142-277 for the web routes this app owns.
// Flutter's "/" (app home) is "/home" here; the landing page owns "/".
// Pure: callers pass what the router read from auth state and shared preferences.

export const WEB_TABS: Record<string, string> = { home: '/home', library: '/library', review: '/vocabulary', inbox: '/inbox', practice: '/practice', admin: '/admin' };
/** Tabs that still live in the Flutter app (app.fluly.io) until they are ported. */
export const FLUTTER_TABS = [] as const;
const KNOWN_TABS = ['home', 'library', 'review', 'inbox', 'practice', 'admin'];

/** `_webTabLocation`: keep ?tab= unless it is missing, "home" or unknown. */
export function tabLocation(search: string, path: string): string {
	const tab = new URLSearchParams(search).get('tab');
	if (!tab || tab === 'home' || !KNOWN_TABS.includes(tab)) return path;
	return `${path}?tab=${tab}`;
}

export type AuthStatus = 'initializing' | 'signed-in' | 'guest';

export interface RedirectInput {
	path: string;
	search: string;
	status: AuthStatus;
	/** Signed-in only: nativeLanguage set and languageLevels has currentLanguage, or onboarding marked complete. */
	onboardingComplete: boolean;
	hasGuestLanguage: boolean;
	/** Signed-in only: pending room invitation (from /login?room=). */
	pendingRoom: string | null;
	wasLoggedIn: boolean;
	/** ?next= on the login routes (validated with safeNext). */
	next?: string | null;
}

export interface RedirectResult {
	to: string | null;
	/** Set when the destination is the Flutter app (full navigation to app.fluly.io). */
	external?: boolean;
	pendingRoom?: string | null;
	clearPendingRoom?: boolean;
}

const ROOM = /^[A-Za-z0-9_-]+$/;

export function decideRedirect(i: RedirectInput): RedirectResult {
	if (i.status === 'initializing') return { to: null };
	const onAuthPath = i.path === '/welcome' || i.path === '/login' || i.path.startsWith('/login/email');
	const isOnboarding = i.path === '/onboarding' || i.path === '/welcome';
	const out: RedirectResult = { to: null };

	if (i.path === '/login') {
		const room = new URLSearchParams(i.search).get('room');
		if (room && ROOM.test(room)) out.pendingRoom = `/speak/room/${room}`;
	}
	const pending = out.pendingRoom ?? i.pendingRoom;

	// An explicit sign-out sends the person to the start page.
	if (i.wasLoggedIn && i.status === 'guest') return { to: '/', clearPendingRoom: true };

	if (i.status === 'guest') {
		if (!onAuthPath && i.path !== '/onboarding') out.clearPendingRoom = true;
		if (i.path === '/complete-profile') return { ...out, to: '/home' };
		if (i.path === '/home' && !i.hasGuestLanguage) return { ...out, to: tabLocation(i.search, '/onboarding') };
		if (isOnboarding && i.hasGuestLanguage) return { ...out, to: tabLocation(i.search, '/home') };
		return out;
	}

	// signed in
	if (!i.onboardingComplete && i.path !== '/onboarding') {
		if (i.path.startsWith('/lesson')) return out;
		return { ...out, to: tabLocation(i.search, '/onboarding') };
	}
	if (i.path === '/onboarding') {
		return { ...out, to: i.onboardingComplete ? tabLocation(i.search, '/home') : null };
	}
	if (pending && i.path === pending) out.clearPendingRoom = true;
	if (onAuthPath) {
		if (pending) return { ...out, to: pending };
		return { ...out, to: safeNext(i.next) ?? '/home' };
	}
	if (i.path === '/home' && pending) return { ...out, to: pending };
	return out;
}

/** Only same-origin, path-absolute targets are followed (open-redirect guard for ?next=). */
export function safeNext(next: string | null | undefined): string | null {
	if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return null;
	// The URL parser drops tabs and line breaks, so "/\t/evil.com" would become "//evil.com": refuse every control character.
	// eslint-disable-next-line no-control-regex
	if (/[\u0000-\u001f\u007f]/.test(next)) return null;
	return next;
}
