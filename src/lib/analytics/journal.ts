// Port of RetentionAnalytics (packages/shared_ui/lib/services/analytics/retention_analytics.dart): the write-only
// Firestore journal. Same shared keys, same batch shape (analyticsJournal rule), same 12-row batches, 2-minute timer,
// 24 uploads per pass, 160 queued batches. Platform is 'web'. Pure TypeScript: transport and storage are injected.
import type { PrefsStore } from '../storage/prefs';

export const CONSENT_KEY = 'fluly_product_analytics_enabled';
export const INSTALL_KEY = 'fluly_analytics_install_v1';
export const QUEUE_KEY = 'fluly_analytics_queue_v1';
export const SIGNED_IN_KEY = `${INSTALL_KEY}_signed_in`;
export const MAX_ROWS = 12;
export const MAX_QUEUE = 160;
export const MAX_ROWS_JSON = 4096;

/** RetentionEvent names from Flutter, plus the web-only `webVital`. */
export type AnalyticsEvent =
	| 'firstLaunch' | 'foreground' | 'session' | 'activeTime' | 'learningTime' | 'onboardingStarted' | 'stepViewed' | 'stepCompleted'
	| 'language' | 'level' | 'miniStarted' | 'miniCompleted' | 'registrationStarted' | 'registrationCompleted' | 'personalization'
	| 'onboardingCompleted' | 'paywall' | 'purchaseStarted' | 'lessonStarted' | 'lessonCompleted' | 'lessonAbandoned' | 'practiceCompleted'
	| 'vocabularyReviewed' | 'goalAchieved' | 'videoStarted' | 'videoCompleted' | 'learning';

export interface Row {
	event: AnalyticsEvent;
	at: number;
	detail?: string;
	value?: number;
}
export interface Batch {
	id: string;
	install: string;
	uid: string;
	preAuth: boolean;
	version: string;
	platform: 'web';
	rows: Row[];
}
export type SendResult = 'ok' | 'denied' | 'retry';

export interface Deps {
	prefs: PrefsStore;
	uuid: () => string;
	now: () => number;
	version: string;
	/** Sends one batch exactly as the rules allow (rows already JSON-encoded). */
	send: (id: string, payload: Record<string, unknown>) => Promise<SendResult>;
	/** Mirrors the opt-out to analyticsPreferences/{uid} (signed-in only). */
	savePreference?: (uid: string, enabled: boolean) => Promise<void>;
}

export class Journal {
	enabled = true;
	private install: string | null = null;
	private uid = '';
	private seenAccount = false;
	private rows: Row[] = [];
	private queue: Batch[] = [];
	private uploading = false;
	private started = false;
	private launchPending = false;

	constructor(private d: Deps) {}

	get currentInstall(): string | null {
		return this.install;
	}
	/** The account new batches are tagged with ('' = guest). */
	get account(): string {
		return this.uid;
	}

	start(opts: { existingInstall: boolean; uid: string }): void {
		if (this.started) return;
		this.started = true;
		this.enabled = this.d.prefs.getBool(CONSENT_KEY) ?? true;
		this.launchPending = !opts.existingInstall && opts.uid === '';
		if (!this.enabled) return;
		this.activate(opts.uid);
	}

	private activate(uid: string): void {
		this.install = this.d.prefs.getString(INSTALL_KEY);
		if (this.install === null) {
			this.install = this.d.uuid();
			this.d.prefs.setString(INSTALL_KEY, this.install);
		} else {
			this.launchPending = false;
		}
		this.queue = [];
		for (const item of this.d.prefs.getStringList(QUEUE_KEY) ?? []) {
			try {
				this.queue.push(JSON.parse(item) as Batch);
			} catch {
				// a corrupt batch must not block the rest of the journal
			}
		}
		this.uid = uid;
		this.seenAccount = this.d.prefs.getBool(SIGNED_IN_KEY) ?? false;
		if (uid !== '') this.markSignedIn();
		if (this.launchPending) this.record('firstLaunch');
		this.launchPending = false;
	}

	record(event: AnalyticsEvent, extra: { detail?: string; value?: number; at?: number } = {}): void {
		if (!this.enabled || this.install === null) return;
		const row: Row = { event, at: extra.at ?? this.d.now() };
		if (extra.detail !== undefined) row.detail = extra.detail;
		if (extra.value !== undefined) row.value = Math.round(extra.value);
		this.rows.push(row);
		if (this.rows.length >= MAX_ROWS) {
			this.seal();
			void this.upload();
		}
	}

	/** The signed-in account changed (sign-in, sign-out). */
	onAuth(uid: string): void {
		if (uid === this.uid) return;
		this.seal();
		this.uid = uid;
		if (uid !== '') this.markSignedIn();
		void this.upload();
	}

	private markSignedIn(): void {
		if (this.seenAccount) return;
		this.seenAccount = true;
		this.d.prefs.setBool(SIGNED_IN_KEY, true);
	}

	/** Turns the rows into batches. A batch whose JSON rows would exceed the rule's 4096 characters is split. */
	seal(): void {
		if (this.rows.length === 0 || this.install === null) return;
		const chunks: Row[][] = [];
		let current: Row[] = [];
		for (const row of this.rows) {
			if (current.length > 0 && JSON.stringify([...current, row]).length > MAX_ROWS_JSON) {
				chunks.push(current);
				current = [];
			}
			current.push(row);
		}
		if (current.length) chunks.push(current);
		for (const rows of chunks) {
			if (JSON.stringify(rows).length > MAX_ROWS_JSON) continue; // a single oversized row can never be valid
			this.queue.push({
				id: this.d.uuid(),
				install: this.install,
				uid: this.uid,
				preAuth: !this.seenAccount && this.uid === '',
				version: this.d.version,
				platform: 'web',
				rows
			});
		}
		this.rows = [];
		if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
		this.persist();
	}

	private persist(): void {
		this.d.prefs.setStringList(QUEUE_KEY, this.queue.map((b) => JSON.stringify(b)));
	}

	/** Seal and upload up to 24 queued batches (the 2-minute timer and page hide call this). */
	async flush(): Promise<void> {
		this.seal();
		await this.upload();
	}

	async upload(): Promise<void> {
		if (this.uploading || !this.enabled) return;
		this.uploading = true;
		try {
			for (const batch of this.queue.slice(0, 24)) {
				if (!this.enabled) return;
				// A batch tagged with another account stays queued until that account is signed in again.
				if (batch.uid !== '' && batch.uid !== this.uid) continue;
				const { id, ...rest } = batch;
				const result = await this.d.send(id, { ...rest, rows: JSON.stringify(rest.rows) });
				if (result === 'retry') break;
				if (result === 'denied' && batch.uid !== '' && batch.uid !== this.uid) break;
				// ok, or a permanently invalid batch: either way it leaves the queue
				this.queue = this.queue.filter((b) => b.id !== id);
				this.persist();
			}
		} finally {
			this.uploading = false;
		}
	}

	async setEnabled(value: boolean, opts: { remote?: boolean } = {}): Promise<void> {
		if (!this.started || value === this.enabled) return;
		this.enabled = value;
		this.launchPending = false;
		if (!value) {
			this.rows = [];
			this.queue = [];
			this.persist();
		}
		this.d.prefs.setBool(CONSENT_KEY, value);
		if (this.uid !== '' && !opts.remote) {
			try {
				await this.d.savePreference?.(this.uid, value);
			} catch {
				// the local choice stays effective
			}
		}
		if (value) this.activate(this.uid);
	}

	/** RetentionAnalytics.forgetAccount: after account deletion, drop this install's queued data and start a new install id. */
	forgetAccount(uid: string): void {
		if (!this.started) return;
		this.rows = [];
		const old = this.install;
		this.queue = this.queue.filter((b) => !(b.install === old || b.uid === uid));
		this.install = this.d.uuid();
		this.seenAccount = false;
		this.uid = '';
		this.persist();
		this.d.prefs.setString(INSTALL_KEY, this.install);
		this.d.prefs.setBool(SIGNED_IN_KEY, false);
	}

	/** analyticsPreferences/{uid}.enabled === false (set elsewhere, for example in the app) switches tracking off here too. */
	async applyRemotePreference(enabled: boolean | null): Promise<void> {
		if (enabled === false && this.enabled) await this.setEnabled(false, { remote: true });
	}
}
