// Offline audio downloads: the pure rules. Port of services/audio/offline_audio_models.dart, offline_audio_service_web.dart (cleanup,
// error texts, content types), LessonModel.allowsOfflineAudioDownload, screens/downloads/bulk_podcast_download_sheet.dart (candidates,
// progress) and utils/playlist_helper_functions.dart (the Downloads playlist document).
import { hasDirectAudioUrl, isPodcast } from './media';

export type DownloadState = 'queued' | 'waitingForWifi' | 'downloading' | 'paused' | 'completed' | 'failed' | 'canceled';
export const DOWNLOAD_STATES: readonly DownloadState[] = ['queued', 'waitingForWifi', 'downloading', 'paused', 'completed', 'failed', 'canceled'];

export interface DownloadSnapshot {
	/** `audioDownloadId`: the IndexedDB key. */
	id: string;
	lessonId: string;
	title: string;
	state: DownloadState;
	receivedBytes: number;
	totalBytes: number;
	retryCount: number;
	/** ISO 8601 UTC. */
	updatedAt: string;
	error: string | null;
}

/** The fields of a lesson that downloading needs (LessonModel.toMap keeps more; the manifest stores these and the Flutter app tolerates it). */
export interface DownloadLesson {
	id: string;
	title: string;
	language: string;
	imageUrl: string | null;
	videoUrl: string | null;
	type: string;
	userId: string;
	source: string;
	metadata: Record<string, unknown>;
	seriesId: string | null;
	seriesTitle: string | null;
	createdAt: string | null;
}

/** What the bulk sheet reports when it closes: how many episodes were queued, how many could not be, and where they are listed. */
export interface BulkResult {
	queued: number;
	failed: number;
	destination: string;
}

export const isTerminal = (s: Pick<DownloadSnapshot, 'state'>): boolean => s.state === 'completed' || s.state === 'failed' || s.state === 'canceled';
/** Queued, downloading, paused or waiting: what the Library's active card lists. */
export const isActive = (s: Pick<DownloadSnapshot, 'state'>): boolean => !isTerminal(s);

/** `AudioDownloadSnapshot.progress`: null while the total is unknown. */
export function progressOf(s: Pick<DownloadSnapshot, 'receivedBytes' | 'totalBytes'>): number | null {
	return s.totalBytes <= 0 ? null : Math.min(1, Math.max(0, s.receivedBytes / s.totalBytes));
}

/** The overall bar of the active card: received over known totals, null when no total is known. */
export function overallProgress(list: ReadonlyArray<Pick<DownloadSnapshot, 'receivedBytes' | 'totalBytes'>>): { received: number; total: number; ratio: number | null } {
	const received = list.reduce((n, s) => n + s.receivedBytes, 0);
	const total = list.reduce((n, s) => n + s.totalBytes, 0);
	return { received, total, ratio: total > 0 ? Math.min(1, Math.max(0, received / total)) : null };
}

/** `bulkPodcastDownloadProgress`: finished episodes count 1, running ones their fraction, episodes that could not be queued count as done. */
export function bulkProgress(list: ReadonlyArray<Pick<DownloadSnapshot, 'state' | 'receivedBytes' | 'totalBytes'>>, requestedCount: number, failedToQueue = 0): number {
	if (requestedCount <= 0) return 0;
	let progress = failedToQueue;
	for (const s of list) progress += s.state === 'completed' || s.state === 'failed' || s.state === 'canceled' ? 1 : (progressOf(s) ?? 0);
	return Math.min(1, Math.max(0, progress / requestedCount));
}

export const defaultBulkCount = (available: number): number => Math.min(5, Math.max(0, available));

// ---- settings (OfflineAudioSettings) ----
export const GB = 1024 * 1024 * 1024;
export interface OfflineSettings {
	maxConcurrentDownloads: number;
	storageLimitBytes: number;
	automaticCleanup: boolean;
	maxRetries: number;
	/** Not used by the browser; kept so the value Flutter wrote survives a save. */
	wifiOnly: boolean;
}
export const DEFAULT_SETTINGS: OfflineSettings = { maxConcurrentDownloads: 2, storageLimitBytes: 2 * GB, automaticCleanup: true, maxRetries: 3, wifiOnly: false };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const int = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback);

/** `OfflineAudioSettings.fromMap`. */
export function parseSettings(raw: unknown): OfflineSettings {
	const m = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
	return {
		wifiOnly: m.wifiOnly === true,
		maxConcurrentDownloads: clamp(int(m.maxConcurrentDownloads, 2), 1, 4),
		storageLimitBytes: clamp(int(m.storageLimitBytes, 2 * GB), 256 * 1024 * 1024, 20 * GB),
		automaticCleanup: m.automaticCleanup !== false,
		maxRetries: clamp(int(m.maxRetries, 3), 0, 5)
	};
}

/** `formatAudioBytes`. */
export function formatBytes(bytes: number | null | undefined): string {
	if (bytes == null || bytes < 0) return '0 B';
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	if (bytes < GB) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	return `${(bytes / GB).toFixed(1)} GB`;
}

/** `audioDownloadId`: the canonical id, else the episode guid, else the lesson id. */
export function downloadId(lesson: Pick<DownloadLesson, 'id' | 'metadata'>): string {
	const canonical = lesson.metadata.canonicalId;
	if (typeof canonical === 'string' && canonical !== '') return canonical;
	const guid = lesson.metadata.episodeGuid;
	if (typeof guid === 'string' && guid !== '') return guid;
	return lesson.id;
}

/** LessonModel.allowsOfflineAudioDownload: direct audio whose source is known to allow saving it. */
export function allowsOfflineDownload(l: Pick<DownloadLesson, 'type' | 'videoUrl' | 'userId' | 'source' | 'metadata'>): boolean {
	if (!hasDirectAudioUrl(l)) return false;
	const m = l.metadata;
	const policy = typeof m.downloadPolicy === 'string' ? m.downloadPolicy : undefined;
	const rights = typeof m.downloadRights === 'string' ? m.downloadRights : undefined;
	return (
		rights === 'publisher_enclosure_user_requested' || rights === 'verified_reusable_audio' || rights === 'public_domain' ||
		isPodcast(l) || l.userId === 'system_librivox' || l.source.toLowerCase() === 'librivox' ||
		policy === 'user_requested_direct' || policy === 'verified_reusable_audio'
	);
}

/** ContentIntegrityMetadata.isExplicit / isDead, read from the lesson metadata the way fromLesson does. */
export function isExplicitOrDead(l: Pick<DownloadLesson, 'metadata'>): boolean {
	const m = l.metadata;
	const validation = typeof m.validation === 'object' && m.validation !== null ? (m.validation as Record<string, unknown>) : {};
	const dead = String(validation.deadLinkStatus ?? m.deadLinkStatus ?? 'unvalidated');
	return String(m.explicitRating ?? 'unrated') === 'explicit' || dead === 'dead';
}

/**
 * `buildBulkPodcastCandidates`: podcasts that may be saved, the seed first, then its series, then the newest. A catalog card has no media
 * URL yet (`videoUrl` null): the catalog only lists direct audio there, and the URL is checked when the episode is queued.
 */
export function bulkCandidates(seed: DownloadLesson, catalog: readonly DownloadLesson[]): DownloadLesson[] {
	const byId = new Map<string, DownloadLesson>();
	for (const e of [seed, ...catalog]) {
		if (!isPodcast(e) || (e.videoUrl !== null && !allowsOfflineDownload(e)) || isExplicitOrDead(e)) continue;
		const id = downloadId(e);
		if (!byId.has(id)) byId.set(id, e);
	}
	const seedId = downloadId(seed);
	const series = seed.seriesId?.trim();
	const rank = (e: DownloadLesson) => (downloadId(e) === seedId ? 0 : series && e.seriesId === series ? 1 : 2);
	const time = (e: DownloadLesson) => (e.createdAt ? Date.parse(e.createdAt) || 0 : 0);
	return [...byId.values()].sort((a, b) => rank(a) - rank(b) || time(b) - time(a));
}

/** `_contentType`. */
export function contentTypeFor(url: string): string {
	let path = url;
	try {
		path = new URL(url).pathname;
	} catch {
		/* a relative or odd URL: the whole string */
	}
	const ext = path.toLowerCase().split('.').pop();
	switch (ext) {
		case 'm4a': return 'audio/mp4';
		case 'aac': return 'audio/aac';
		case 'ogg': case 'oga': case 'opus': return 'audio/ogg';
		case 'wav': return 'audio/wav';
		case 'flac': return 'audio/flac';
		default: return 'audio/mpeg';
	}
}

// ---- messages (English keys; the screens translate them with t()) ----
export const MSG = {
	unavailable: 'The publisher audio is unavailable.',
	tooLarge: 'This file is larger than the configured storage limit.',
	empty: 'The downloaded audio file is empty.',
	removed: 'The publisher removed this audio.',
	blocked: 'The publisher blocked this download.',
	network: 'The network transfer failed. You can retry it.',
	canceled: 'Download canceled.',
	autoRemoved: 'Removed automatically to stay within the storage limit.',
	missing: 'The completed file is missing. Download it again.',
	noUrl: 'This lesson does not have a downloadable media URL.',
	noSpace: 'There is not enough free space in this browser.'
} as const;

/** `_friendlyError`: an HTTP status or a failed transfer (a network error, or a host that does not allow cross-origin reads). */
export function friendlyError(error: unknown): string {
	const status = (error as { status?: number } | null)?.status;
	if (typeof status === 'number') {
		if (status === 404 || status === 410) return MSG.removed;
		if (status === 403) return MSG.blocked;
		return MSG.network;
	}
	const name = (error as { name?: string } | null)?.name;
	if (name === 'AbortError') return MSG.canceled;
	if (name === 'QuotaExceededError') return MSG.noSpace;
	const text = error instanceof Error ? error.message : '';
	const known = Object.values(MSG) as string[];
	if (known.includes(text)) return text;
	return MSG.network;
}

// ---- storage cleanup ----
export interface StoredFile {
	id: string;
	size: number;
	updatedAt: string;
}

/**
 * `cleanupStorage`: nothing happens while the files fit in the limit (less what the next download needs). Otherwise the oldest completed
 * files (never `excludingId`) go until the total is at or under 85 percent of that allowance.
 */
export function planCleanup(files: readonly StoredFile[], limitBytes: number, requiredFreeBytes = 0, excludingId: string | null = null): string[] {
	let usage = files.reduce((n, f) => n + f.size, 0);
	const maximum = clamp(limitBytes - requiredFreeBytes, 0, limitBytes);
	if (usage <= maximum) return [];
	const target = Math.round(maximum * 0.85);
	const out: string[] = [];
	const candidates = files.filter((f) => f.id !== excludingId).sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
	for (const f of candidates) {
		if (f.size <= 0) continue;
		out.push(f.id);
		usage -= f.size;
		if (usage <= target) break;
	}
	return out;
}

// ---- the manifest in SharedPreferences (offline_audio_web_manifest_v1) ----
/** One manifest entry as Flutter writes it: the lesson as LessonModel.toMap (text fields emptied), then the task state. */
export interface ManifestEntry {
	lesson: DownloadLesson;
	state: DownloadState;
	receivedBytes: number;
	totalBytes: number;
	retryCount: number;
	updatedAt: string;
	error: string | null;
}

export function toManifest(entries: readonly { lesson: DownloadLesson; snapshot: DownloadSnapshot }[]): unknown[] {
	return entries.map(({ lesson, snapshot: s }) => ({
		lesson: {
			id: lesson.id, userId: lesson.userId, title: lesson.title, language: lesson.language, content: '', sentences: [], transcript: [],
			createdAt: lesson.createdAt ?? new Date(0).toISOString(), progress: 0, imageUrl: lesson.imageUrl, isFavorite: false, type: lesson.type,
			originality: 'original', difficulty: 'intermediate', genre: 'general', source: lesson.source, originalAuthorId: null, isPublic: false,
			isPublished: false, tags: [], likes: 0, views: 0, commentCount: 0, metadata: lesson.metadata, seriesId: lesson.seriesId,
			seriesTitle: lesson.seriesTitle, seriesIndex: null, videoUrl: lesson.videoUrl, subtitleUrl: null, isLocal: false
		},
		state: s.state, receivedBytes: s.receivedBytes, totalBytes: s.totalBytes, retryCount: s.retryCount, updatedAt: s.updatedAt, error: s.error
	}));
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Reads a manifest written by either app; entries that are not objects with a lesson are skipped, a corrupt string gives none. */
export function parseManifest(raw: string | null): ManifestEntry[] {
	if (!raw) return [];
	let list: unknown;
	try {
		list = JSON.parse(raw);
	} catch {
		return [];
	}
	if (!Array.isArray(list)) return [];
	const out: ManifestEntry[] = [];
	for (const item of list) {
		if (typeof item !== 'object' || item === null) continue;
		const e = item as Record<string, unknown>;
		const l = e.lesson;
		if (typeof l !== 'object' || l === null) continue;
		const m = l as Record<string, unknown>;
		const id = str(m.id) ?? '';
		if (id === '') continue;
		const state = DOWNLOAD_STATES.find((s) => s === e.state) ?? 'paused';
		out.push({
			lesson: {
				id, title: str(m.title) ?? 'Untitled', language: str(m.language) ?? 'en', imageUrl: str(m.imageUrl), videoUrl: str(m.videoUrl), type: str(m.type) ?? 'audio',
				userId: str(m.userId) ?? '', source: str(m.source) ?? 'system', metadata: typeof m.metadata === 'object' && m.metadata !== null && !Array.isArray(m.metadata) ? (m.metadata as Record<string, unknown>) : {},
				seriesId: str(m.seriesId), seriesTitle: str(m.seriesTitle), createdAt: str(m.createdAt)
			},
			state, receivedBytes: int(e.receivedBytes, 0), totalBytes: int(e.totalBytes, 0), retryCount: int(e.retryCount, 0),
			updatedAt: str(e.updatedAt) && !Number.isNaN(Date.parse(str(e.updatedAt) as string)) ? (str(e.updatedAt) as string) : new Date().toISOString(),
			error: str(e.error)
		});
	}
	return out;
}

/** What a manifest entry becomes after a reload (`_recoverManifest`): a file wins; a running task is paused; a missing finished file fails. */
export function recoveredState(old: DownloadState, hasBlob: boolean): DownloadState {
	if (hasBlob) return 'completed';
	if (old === 'downloading' || old === 'queued') return 'paused';
	if (old === 'completed') return 'failed';
	return old;
}

// ---- the Downloads playlist ----
export const DOWNLOADS_PLAYLIST_NAME = 'Downloads';

/** `_downloadsPlaylistId`. */
export function downloadsPlaylistId(language: string): string {
	return `downloads_${language.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`;
}

/** The fields `addLessonsToDownloadsPlaylist` merges into `users/{uid}/playlists/downloads_<lang>` (updatedAt and the arrayUnion are added by the backend). */
export function downloadsPlaylistDoc(language: string, lessons: ReadonlyArray<{ id: string; imageUrl: string | null }>): { id: string; name: string; language: string; kind: 'downloads'; lessonIds: string[]; thumbnailUrl: string } {
	const ids = [...new Set(lessons.map((l) => l.id).filter((id) => id !== ''))];
	return { id: downloadsPlaylistId(language), name: DOWNLOADS_PLAYLIST_NAME, language, kind: 'downloads', lessonIds: ids, thumbnailUrl: lessons[0]?.imageUrl ?? '' };
}

/** The title of the progress dialog (`_AudioDownloadDialogState._title`). */
export function dialogTitle(state: DownloadState | undefined, podcast: boolean): string {
	switch (state) {
		case 'waitingForWifi': return 'Waiting for Wi-Fi';
		case 'paused': return 'Download paused';
		case 'failed': return 'Download failed';
		case 'queued': return 'Download queued';
		default: return podcast ? 'Downloading podcast' : 'Downloading audio';
	}
}

/** The label of the menu entry (`showLessonOptions`). */
export function menuLabel(downloaded: boolean, state: DownloadState | undefined): string {
	if (downloaded) return 'Remove download';
	if (state === 'paused' || state === 'failed' || state === 'waitingForWifi') return 'Resume download';
	if (state === 'downloading' || state === 'queued') return 'Manage download';
	return 'Download';
}

/** The state names the screens show (English keys, translated with t()). `done` is the word for a finished download. */
export function stateLabel(state: DownloadState, done = 'Available offline'): string {
	switch (state) {
		case 'queued': return 'Queued';
		case 'waitingForWifi': return 'Waiting for Wi-Fi';
		case 'downloading': return 'Downloading';
		case 'paused': return 'Paused';
		case 'completed': return done;
		case 'failed': return 'Failed';
		case 'canceled': return 'Canceled';
	}
}
