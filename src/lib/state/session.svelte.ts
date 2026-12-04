// Browser-only session state. Starts "unknown" so the UI shows neutral controls (no "Sign in" flash).
// Firebase Auth is only loaded on idle, or immediately when something needs it.
import { browser } from '$app/environment';
import { type Backend, type Profile, type SessionUser, getBackend } from '../firebase/backend';
import { guestId, hasJournalProgress, readJournal } from '../domain/guest';
import { hasGuestLanguage, isCompleteForUser } from '../domain/onboarding';
import { hasSavedLearningLanguage } from '../domain/user-profile';
import { browserPrefs } from '../storage/prefs';
import { SIGNED_IN_HINT_KEY, readSignedInHint, writeSignedInHint } from './hint';

export type SessionStatus = 'unknown' | 'guest' | 'signed-in';

export { SIGNED_IN_HINT_KEY, readSignedInHint, writeSignedInHint };

class Session {
	status = $state<SessionStatus>('unknown');
	user = $state<SessionUser | null>(null);
	profile = $state<Profile | null>(null);
	/** True after an explicit signed-in to signed-out transition (router: didLogOut). */
	wasSignedIn = $state(false);
	/** Bumped when onboarding preferences change so guards re-evaluate. */
	revision = $state(0);

	private started: Promise<Backend> | null = null;
	private resolved: Promise<void> | null = null;
	private resolveFn: (() => void) | null = null;
	private off: (() => void) | null = null;

	/** Begin restoring the session. Safe to call many times. */
	start(): Promise<Backend> {
		if (!browser) return Promise.reject(new Error('session is browser only'));
		this.started ??= (async () => {
			this.resolved = new Promise((r) => (this.resolveFn = r));
			const backend = await getBackend();
			this.off = backend.onSession((u) => void this.apply(backend, u));
			return backend;
		})();
		return this.started;
	}

	/** Resolves when the first session callback has been handled. */
	async whenResolved(): Promise<void> {
		await this.start();
		await this.resolved;
	}

	/** True while the status is an assumption (no signed-in hint, Firebase Auth not loaded yet). */
	provisional = $state(false);

	/**
	 * No hint means almost certainly a guest: show guest UI without downloading Firebase Auth. The real session is
	 * resolved the first time something needs it (sign-in click, a signed-in-only action), via start().
	 */
	assumeGuest(): void {
		if (this.status === 'unknown') {
			this.status = 'guest';
			this.provisional = true;
		}
	}

	startOnIdle(): void {
		if (!browser) return;
		const go = () => void this.start();
		if ('requestIdleCallback' in window) window.requestIdleCallback(go, { timeout: 3000 });
		else setTimeout(go, 1500);
	}

	/** Router input: is onboarding complete for the current person? (app_router.dart redirect) */
	get onboardingComplete(): boolean {
		void this.revision;
		const prefs = browserPrefs();
		if (this.status === 'signed-in' && this.user && this.profile) {
			return (
				hasSavedLearningLanguage(this.profile) ||
				isCompleteForUser(prefs, this.user.uid, Object.keys(this.profile.languageLevels).length > 0)
			);
		}
		return false;
	}
	get hasGuestLanguage(): boolean {
		void this.revision;
		return hasGuestLanguage(browserPrefs());
	}
	touchPreferences(): void {
		this.revision += 1;
	}

	/** Updates fields of the cached users/{uid} document after the app itself wrote them (AuthBloc emits the changed user). */
	mergeProfileDoc(fields: Record<string, unknown>): void {
		if (this.profile) this.profile = { ...this.profile, doc: { ...this.profile.doc, ...fields } };
	}

	async refreshProfile(): Promise<void> {
		if (!this.user) return;
		const backend = await this.start();
		const p = await backend.getProfile(this.user.uid);
		if (p) this.profile = p;
	}

	private async apply(backend: Backend, u: SessionUser | null): Promise<void> {
		if (!u) {
			if (this.status === 'signed-in') this.wasSignedIn = true;
			this.user = null;
			this.profile = null;
			this.provisional = false;
			this.status = 'guest';
			writeSignedInHint(false);
			this.resolveFn?.();
			return;
		}
		let profile: Profile | null = null;
		try {
			profile = await backend.getProfile(u.uid);
			if (profile === null) {
				// Signed in without a users/{uid} document: Flutter creates its default profile (Google first
				// sign-in, or a recovered account) and the person then goes through onboarding.
				await backend.createProfile(u, u.provider === 'google.com' ? 'google' : u.provider === 'apple.com' ? 'apple' : 'recovery');
				profile = await backend.getProfile(u.uid);
			}
		} catch {
			profile = null;
		}
		if (profile === null) {
			// Firestore unreachable: stay a guest rather than guess; the next load retries.
			this.user = null;
			this.profile = null;
			this.status = 'guest';
			this.resolveFn?.();
			return;
		}
		this.user = u;
		this.profile = profile;
		this.wasSignedIn = false;
		this.provisional = false;
		this.status = 'signed-in';
		writeSignedInHint(true);
		this.resolveFn?.();
		void this.migrateGuest(backend, u.uid);
	}

	private async migrateGuest(backend: Backend, uid: string): Promise<void> {
		const prefs = browserPrefs();
		const journal = readJournal(prefs);
		if (!hasJournalProgress(journal)) return;
		// The backend clears the guest keys itself after every write succeeded.
		await backend.migrateGuest(uid, journal, guestId(prefs));
	}

	async signOut(): Promise<void> {
		const backend = await this.start();
		// PushTokenService.unregister: this browser stops receiving this account's alerts; a failure never blocks signing out.
		try {
			if (this.user && (await backend.pushPermission()) === 'granted') await (await import('../features/push/push')).unregisterForSignOut();
		} catch {
			// ignored
		}
		await backend.signOut();
		// Clear the landing-page hint now: the auth callback that does it too can arrive after a navigation.
		writeSignedInHint(false);
	}

	destroy(): void {
		this.off?.();
	}
}

export const session = new Session();
