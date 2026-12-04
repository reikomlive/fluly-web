// The one function the reader calls: a downloaded lesson plays from its stored file. A lesson that was never downloaded costs one string
// search in the manifest; the lookup code (IndexedDB, object URLs) is fetched only when the manifest names the lesson.
import { browserPrefs } from '../../storage/prefs';
import { MANIFEST_KEY } from './keys';

export async function offlineSrc(lessonId: string, url: string): Promise<string> {
	if (!browserPrefs().getString(MANIFEST_KEY)?.includes(JSON.stringify(lessonId))) return url;
	return (await (await import('./lookup')).offlineUrlFor(lessonId)) ?? url;
}
