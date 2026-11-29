// XP is flushed at most every 5 minutes (AuthBloc._onAuthUpdateXP), and when the page is hidden or goes away.
// Shared by the reader and the vocabulary page.
//
// Leaving the page: a Firestore SDK write usually does not finish while the page unloads, so `flushOnUnload` sends the same increment as a
// keepalive REST commit (Backend.addXpOnUnload, the pattern of the room leave). That needs an ID token at hand, so one is fetched ahead
// while XP is pending. Counting: every flush takes the pending amount out of the buffer BEFORE sending it, so visibilitychange (hidden)
// followed by pagehide, or a timer flush in flight, can never send the same XP twice. A send that fails while the page stays open is put
// back; one that was in flight when the page died is not resent (at most once: a lost increment is better than a doubled one).
import type { Backend } from '../../firebase/backend';

const TOKEN_MAX_AGE_MS = 40 * 60 * 1000; // ID tokens last an hour

export class XpBuffer {
	private pending = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private token: { value: string; at: number } | null = null;
	private tokenLoading = false;
	/** The backend once it has loaded, so an unload flush can call it with no await before the request. */
	private loaded: Backend | null = null;
	constructor(
		private backend: () => Promise<Backend>,
		private uid: string | (() => string | null),
		private ms = 5 * 60 * 1000,
		private now: () => number = Date.now
	) {}

	private get who(): string | null {
		return typeof this.uid === 'function' ? this.uid() : this.uid;
	}

	add(n: number): void {
		if (n <= 0) return;
		this.pending += n;
		if (this.timer) clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.flush(), this.ms);
		this.warmToken();
	}

	/** Fetches an ID token ahead of a possible unload (fire and forget, at most one request at a time). */
	private warmToken(): void {
		if (this.tokenLoading || (this.token && this.now() - this.token.at < TOKEN_MAX_AGE_MS)) return;
		this.tokenLoading = true;
		void this.backend()
			.then((b) => ((this.loaded = b), b.getIdToken()))
			.then((value) => {
				if (value) this.token = { value, at: this.now() };
			})
			.catch(() => undefined)
			.finally(() => (this.tokenLoading = false));
	}

	async flush(): Promise<void> {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		const uid = this.who;
		if (!uid || this.pending <= 0) return;
		const n = this.pending;
		this.pending = 0;
		try {
			await (await this.backend()).addXp(uid, n);
		} catch {
			this.pending += n; // retried with the next flush
		}
	}

	/**
	 * The page is being hidden or closed: send what is pending right now, with a keepalive request when a token is at hand (otherwise the
	 * ordinary write, best effort). Synchronous apart from the request itself, and safe to call from visibilitychange and pagehide both.
	 */
	flushOnUnload(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		const uid = this.who;
		if (!uid || this.pending <= 0) return;
		const n = this.pending;
		this.pending = 0;
		this.warmToken();
		const fresh = this.token && this.now() - this.token.at < TOKEN_MAX_AGE_MS ? this.token.value : null;
		const restore = () => (this.pending += n); // refused or offline while the page is still here
		if (this.loaded && fresh) {
			// the request is made inside this event handler
			void this.loaded.addXpOnUnload(uid, n, fresh).then((ok) => ok || restore(), restore);
			return;
		}
		void this.backend().then((b) => b.addXp(uid, n)).catch(restore);
	}
}
