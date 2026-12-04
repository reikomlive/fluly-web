// The offline audio service (offline_audio_service_web.dart): a download queue that fetches a lesson's audio into IndexedDB, with the
// manifest and the settings kept in SharedPreferences under Flutter's keys. Flutter Web restarts a paused or failed download from zero
// (it reads the whole response); this does the same, so a resumed download never depends on a host honouring Range requests.
import { browserPrefs } from '../../storage/prefs';
import {
	DEFAULT_SETTINGS, MSG, contentTypeFor, downloadId, friendlyError, isTerminal, parseManifest, parseSettings, planCleanup,
	recoveredState, toManifest, type DownloadLesson, type DownloadSnapshot, type OfflineSettings
} from '../../domain/downloads';
import { MANIFEST_KEY, SETTINGS_KEY } from './keys';
import { forgetOfflineUrl } from './lookup';
import { deleteBlob, readBlob, writeBlob } from './store';

interface Task {
	lesson: DownloadLesson;
	snapshot: DownloadSnapshot;
}

export interface RemoteInfo {
	available: boolean;
	sizeBytes: number | null;
}

const now = () => new Date().toISOString();

class OfflineAudio {
	/** Newest first (`taskSnapshots`). Replaced, never mutated, so readers re-run. */
	snapshots = $state.raw<DownloadSnapshot[]>([]);
	settings = $state.raw<OfflineSettings>({ ...DEFAULT_SETTINGS });
	/** False until the manifest has been read: the screens show nothing about downloads before then. */
	ready = $state(false);

	private tasks = new Map<string, Task>();
	private controllers = new Map<string, AbortController>();
	private active = new Set<string>();
	private initializing: Promise<void> | null = null;
	private persistTimer: ReturnType<typeof setTimeout> | null = null;
	private emitTimer: ReturnType<typeof setTimeout> | null = null;

	initialize(): Promise<void> {
		this.initializing ??= this.load();
		return this.initializing;
	}

	private async load(): Promise<void> {
		const prefs = browserPrefs();
		try {
			const raw = prefs.getString(SETTINGS_KEY);
			if (raw) this.settings = parseSettings(JSON.parse(raw));
		} catch {
			this.settings = { ...DEFAULT_SETTINGS };
		}
		for (const e of parseManifest(prefs.getString(MANIFEST_KEY))) {
			const id = downloadId(e.lesson);
			let blob: Blob | null = null;
			try {
				blob = await readBlob(id);
			} catch {
				/* storage unavailable: the entry is recovered without a file */
			}
			const state = recoveredState(e.state, blob !== null);
			this.tasks.set(id, {
				lesson: e.lesson,
				snapshot: {
					id, lessonId: e.lesson.id, title: e.lesson.title, state, receivedBytes: blob?.size ?? e.receivedBytes, totalBytes: blob?.size ?? e.totalBytes,
					retryCount: e.retryCount, updatedAt: e.updatedAt, error: state === 'failed' && e.state === 'completed' ? MSG.missing : e.error
				}
			});
		}
		this.publish();
		this.ready = true;
	}

	/** Rebuilds `snapshots`. Progress ticks are batched, everything else shows at once. */
	private publish(batched = false): void {
		if (batched) {
			this.emitTimer ??= setTimeout(() => ((this.emitTimer = null), this.publish()), 120);
			return;
		}
		if (this.emitTimer) clearTimeout(this.emitTimer);
		this.emitTimer = null;
		this.snapshots = [...this.tasks.values()].map((t) => t.snapshot).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
	}

	private set(key: string, patch: Partial<DownloadSnapshot>, o: { persist?: boolean; batched?: boolean } = {}): void {
		const task = this.tasks.get(key);
		if (!task) return;
		task.snapshot = { ...task.snapshot, updatedAt: now(), ...patch };
		this.publish(o.batched);
		if (o.persist !== false) this.persist();
	}

	private persist(): void {
		this.persistTimer ??= setTimeout(() => {
			this.persistTimer = null;
			browserPrefs().setString(MANIFEST_KEY, JSON.stringify(toManifest([...this.tasks.values()])));
		}, 0);
	}

	snapshotOf(lesson: Pick<DownloadLesson, 'id' | 'metadata'>): DownloadSnapshot | null {
		return this.tasks.get(downloadId(lesson))?.snapshot ?? null;
	}

	lessonFor(id: string): DownloadLesson | null {
		return this.tasks.get(id)?.lesson ?? null;
	}

	async isDownloaded(lesson: Pick<DownloadLesson, 'id' | 'metadata'>): Promise<boolean> {
		await this.initialize();
		try {
			return (await readBlob(downloadId(lesson))) !== null;
		} catch {
			return false;
		}
	}

	/** `probe`: a HEAD request. A host that blocks HEAD (or cross-origin reads) is not treated as missing; the download decides. */
	async probe(lesson: DownloadLesson): Promise<RemoteInfo> {
		let url: URL;
		try {
			url = new URL(lesson.videoUrl ?? '');
		} catch {
			return { available: false, sizeBytes: null };
		}
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return { available: false, sizeBytes: null };
		try {
			const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(20_000) });
			const length = Number(r.headers.get('content-length'));
			return { available: (r.status >= 200 && r.status < 400) || r.status === 403 || r.status === 405 || r.status >= 500, sizeBytes: Number.isFinite(length) && length > 0 ? length : null };
		} catch {
			return { available: true, sizeBytes: null };
		}
	}

	async enqueue(lesson: DownloadLesson): Promise<DownloadSnapshot> {
		await this.initialize();
		const key = downloadId(lesson);
		const scheme = (() => {
			try {
				return new URL(lesson.videoUrl ?? '').protocol;
			} catch {
				return '';
			}
		})();
		if (scheme !== 'http:' && scheme !== 'https:') throw new Error(MSG.noUrl);

		const blob = await readBlob(key).catch(() => null);
		if (blob) {
			const snapshot: DownloadSnapshot = { id: key, lessonId: lesson.id, title: lesson.title, state: 'completed', receivedBytes: blob.size, totalBytes: blob.size, retryCount: 0, updatedAt: now(), error: null };
			this.tasks.set(key, { lesson, snapshot });
			this.publish();
			this.persist();
			return snapshot;
		}
		const previous = this.tasks.get(key);
		if (previous && previous.snapshot.state !== 'canceled' && previous.snapshot.state !== 'failed') return previous.snapshot;
		const snapshot: DownloadSnapshot = { id: key, lessonId: lesson.id, title: lesson.title, state: 'queued', receivedBytes: 0, totalBytes: previous?.snapshot.totalBytes ?? 0, retryCount: 0, updatedAt: now(), error: null };
		this.tasks.set(key, { lesson, snapshot });
		this.publish();
		this.persist();
		void this.pump();
		// Ask the browser not to evict what the person chose to keep (a no-op where it needs no permission or is not supported).
		void navigator.storage?.persist?.().catch(() => undefined);
		return snapshot;
	}

	pause(id: string): void {
		const t = this.tasks.get(id);
		if (!t || isTerminal(t.snapshot)) return;
		this.set(id, { state: 'paused' });
		this.controllers.get(id)?.abort();
	}

	resume(id: string): void {
		const t = this.tasks.get(id);
		if (!t) return;
		if (t.snapshot.state !== 'paused' && t.snapshot.state !== 'failed' && t.snapshot.state !== 'waitingForWifi') return;
		this.set(id, { state: 'queued', receivedBytes: 0, error: null });
		void this.pump();
	}

	retry(id: string): void {
		if (!this.tasks.has(id)) return;
		this.set(id, { state: 'queued', retryCount: 0, receivedBytes: 0, error: null });
		void this.pump();
	}

	cancel(id: string): void {
		const t = this.tasks.get(id);
		if (!t) return;
		this.set(id, { state: 'canceled' });
		this.controllers.get(id)?.abort();
	}

	async remove(id: string): Promise<void> {
		await this.initialize();
		this.cancel(id);
		await deleteBlob(id).catch(() => undefined);
		forgetOfflineUrl(id);
		this.tasks.delete(id);
		this.publish();
		this.persist();
	}

	async removeLesson(lesson: Pick<DownloadLesson, 'id' | 'metadata'>): Promise<void> {
		await this.remove(downloadId(lesson));
	}

	async updateSettings(value: OfflineSettings): Promise<void> {
		await this.initialize();
		this.settings = parseSettings(value);
		browserPrefs().setString(SETTINGS_KEY, JSON.stringify(this.settings));
		if (this.settings.automaticCleanup) await this.cleanup();
		void this.pump();
	}

	private async files(): Promise<Array<{ id: string; size: number; updatedAt: string }>> {
		const out = [];
		for (const t of this.tasks.values()) {
			if (t.snapshot.state !== 'completed') continue;
			const blob = await readBlob(t.snapshot.id).catch(() => null);
			out.push({ id: t.snapshot.id, size: blob?.size ?? 0, updatedAt: t.snapshot.updatedAt });
		}
		return out;
	}

	async storageUsageBytes(): Promise<number> {
		await this.initialize();
		return (await this.files()).reduce((n, f) => n + f.size, 0);
	}

	async cleanup(excludingId: string | null = null, requiredFreeBytes = 0): Promise<void> {
		await this.initialize();
		if (!this.settings.automaticCleanup) return;
		const doomed = planCleanup(await this.files(), this.settings.storageLimitBytes, requiredFreeBytes, excludingId);
		for (const id of doomed) {
			await deleteBlob(id).catch(() => undefined);
			forgetOfflineUrl(id);
			this.set(id, { state: 'canceled', error: MSG.autoRemoved }, { persist: false });
		}
		if (doomed.length > 0) this.persist();
	}

	private async pump(): Promise<void> {
		for (const t of this.tasks.values()) {
			if (this.active.size >= this.settings.maxConcurrentDownloads) break;
			if (t.snapshot.state !== 'queued' || this.active.has(t.snapshot.id)) continue;
			this.active.add(t.snapshot.id);
			void this.run(t);
		}
	}

	private async run(task: Task): Promise<void> {
		const key = task.snapshot.id;
		const controller = new AbortController();
		this.controllers.set(key, controller);
		const stopped = () => this.tasks.get(key)?.snapshot.state === 'paused' || this.tasks.get(key)?.snapshot.state === 'canceled' || !this.tasks.has(key);
		try {
			const info = await this.probe(task.lesson);
			if (!info.available) throw new Error(MSG.unavailable);
			if (info.sizeBytes !== null && info.sizeBytes > this.settings.storageLimitBytes) throw new Error(MSG.tooLarge);
			if (info.sizeBytes !== null) {
				const est = await navigator.storage?.estimate?.().catch(() => undefined);
				if (est?.quota && est.usage !== undefined && info.sizeBytes > est.quota - est.usage) throw new Error(MSG.noSpace);
			}
			if (this.settings.automaticCleanup) await this.cleanup(key, info.sizeBytes ?? 0);
			if (stopped()) return;
			this.set(key, { state: 'downloading', totalBytes: info.sizeBytes ?? 0, receivedBytes: 0, error: null });

			const response = await fetch(task.lesson.videoUrl as string, { signal: controller.signal, redirect: 'follow' });
			if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
			const header = Number(response.headers.get('content-length'));
			const total = Number.isFinite(header) && header > 0 ? header : (this.tasks.get(key)?.snapshot.totalBytes ?? 0);
			const chunks: Uint8Array[] = [];
			let received = 0;
			if (!response.body) throw new Error(MSG.network);
			const reader = response.body.getReader();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				chunks.push(value);
				received += value.byteLength;
				if (this.tasks.get(key)?.snapshot.state === 'downloading') this.set(key, total > 0 ? { receivedBytes: received, totalBytes: total } : { receivedBytes: received }, { persist: false, batched: true });
			}
			if (received <= 1024) throw new Error(MSG.empty);
			if (stopped()) return;
			const blob = new Blob(chunks as BlobPart[], { type: contentTypeFor(task.lesson.videoUrl as string) });
			await writeBlob(key, blob);
			// Canceled or removed while the blob was being written: the stored copy is dropped and the task is not marked completed.
			if (stopped()) {
				await deleteBlob(key).catch(() => undefined);
				return;
			}
			this.set(key, { state: 'completed', receivedBytes: blob.size, totalBytes: blob.size, retryCount: 0, error: null });
		} catch (error) {
			if (stopped()) return;
			this.set(key, { state: 'failed', retryCount: (this.tasks.get(key)?.snapshot.retryCount ?? 0) + 1, error: friendlyError(error) });
		} finally {
			this.controllers.delete(key);
			this.active.delete(key);
			this.persist();
			void this.pump();
		}
	}
}

export const offlineAudio = new OfflineAudio();
