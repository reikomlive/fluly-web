// Settings > Clear Lesson Cache (Flutter's ClearCacheButton clears the lesson cache of the user and language, so lessons reload fresh).
// The web keeps lesson data in two places only: the service worker's runtime caches and a few in-memory lists of this page. Offline audio
// downloads (IndexedDB fluly_offline_audio_v1 and its manifest), settings, vocabulary and the sign-in are other stores and are never touched.
import { clearableCaches } from './rules';
import { clearCardCache } from '../features/home/catalog-client';
import { clearSignalCaches } from '../features/recommendation/signals';

/** Returns how many worker caches were removed. Rejects when the browser refuses to delete one. */
export async function clearLessonCache(): Promise<number> {
	clearCardCache();
	clearSignalCaches();
	if (typeof caches === 'undefined') return 0;
	const names = clearableCaches(await caches.keys());
	for (const name of names) await caches.delete(name);
	return names.length;
}
