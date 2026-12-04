// What the reader needs: the stored file of a lesson as an object URL. Loaded with a dynamic import, and only when the manifest in local
// storage names the lesson (see `mayBeDownloaded` in playback.svelte.ts), so a lesson page that was never downloaded pays nothing.
import { browserPrefs } from '../../storage/prefs';
import { downloadId, parseManifest } from '../../domain/downloads';
import { MANIFEST_KEY } from './keys';
import { readBlob } from './store';

const urls = new Map<string, string>();

/** The object URL of the downloaded file for a lesson id (the lesson id or its download id), or null when there is no file. */
export async function offlineUrlFor(lessonId: string): Promise<string | null> {
	try {
		const entry = parseManifest(browserPrefs().getString(MANIFEST_KEY)).find((e) => e.lesson.id === lessonId || downloadId(e.lesson) === lessonId);
		if (!entry) return null;
		const key = downloadId(entry.lesson);
		const cached = urls.get(key);
		if (cached) return cached;
		const blob = await readBlob(key);
		if (!blob) return null;
		const url = URL.createObjectURL(blob);
		urls.set(key, url);
		return url;
	} catch {
		return null;
	}
}

/** Called when a download is removed, so a later play does not use a stale URL. */
export function forgetOfflineUrl(key: string): void {
	const u = urls.get(key);
	if (u) URL.revokeObjectURL(u);
	urls.delete(key);
}
