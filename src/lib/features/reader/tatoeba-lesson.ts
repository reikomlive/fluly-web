// A Tatoeba playlist episode (`tatoeba_<lang>_<band>_part<N>`) is not a catalog or Firestore lesson: Flutter builds it on the device from the
// person's pair file and passes it to the reader. Here the same episode is cut from the pair's static file (features/home/tatoeba-client.ts),
// for the language pair of the signed-in person. The Home offers the playlists to a signed-in person only (HomeScreen._loadTatoebaPlaylists).
import { toLessonView } from '../../domain/lesson-view';
import { parseTatoebaId } from '../../domain/tatoeba-id';
import { preferences } from '../../state/preferences.svelte';
import { session } from '../../state/session.svelte';
import { loadTatoebaSet } from '../home/tatoeba-client';
import type { RemoteLesson } from './public-lesson';

export const isTatoebaLessonId = (id: string): boolean => parseTatoebaId(id) !== null;

/** The native language of the signed-in person; a guest has no playlists on the Home, but a Tatoeba link they open uses their browser's native language. */
async function nativeLanguage(): Promise<string | null> {
	await session.whenResolved();
	if (session.status === 'signed-in') return session.profile?.nativeLanguage || 'en';
	preferences.init(); // the page load runs before the reader mounts: read the guest's saved choice now (init only reads storage)
	return preferences.nativeLanguage || 'en';
}

export async function loadTatoebaLesson(id: string, fetchFn: typeof fetch = fetch): Promise<RemoteLesson> {
	const parsed = parseTatoebaId(id);
	const native = await nativeLanguage();
	if (!parsed || !native) return { status: 'missing' };
	const lesson = (await loadTatoebaSet(native, parsed.target, fetchFn))?.lessons.get(id);
	// Not indexable: the page is personal (it depends on the person's native language) and has no canonical URL worth crawling.
	return lesson ? { status: 'found', lesson: toLessonView(lesson), source: 'lessons', indexable: false } : { status: 'missing' };
}

/** The episode cards of a Tatoeba series for the reader's playlist panel, or [] (a guest, or a pair with no file). */
export async function loadTatoebaSeries(seriesId: string, target: string): Promise<import('../../domain/card').LessonCard[]> {
	const native = await nativeLanguage();
	if (!native) return [];
	return (await loadTatoebaSet(native, target))?.bySeries[seriesId] ?? [];
}
