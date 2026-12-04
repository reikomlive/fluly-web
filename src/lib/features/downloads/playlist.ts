// The Downloads playlist (utils/playlist_helper_functions.dart): a finished or backgrounded download is listed in `downloads_<language>`.
// Playlist problems never fail a download: the audio stays available offline even when the write is refused.
import type { DownloadLesson } from '../../domain/downloads';
import { downloadsPlaylistId } from '../../domain/downloads';
import { getBackend } from '../../firebase/backend';

/** `_canonicalDownloadLesson`: a saved copy is listed under the id of the lesson it was copied from. */
const canonical = (l: DownloadLesson): { id: string; imageUrl: string | null; language: string } => {
	const c = l.metadata.canonicalId;
	return { id: typeof c === 'string' && c !== '' ? c : l.id, imageUrl: l.imageUrl, language: l.language };
};

export async function addToDownloadsPlaylist(uid: string | null, lessons: readonly DownloadLesson[]): Promise<void> {
	const items = lessons.map(canonical).filter((l) => l.id !== '');
	if (!uid || items.length === 0) return;
	try {
		await (await getBackend()).addLessonsToDownloadsPlaylist(uid, items[0].language, items);
	} catch {
		/* delayed playlist sync */
	}
}

export async function removeFromDownloadsPlaylist(uid: string | null, lesson: DownloadLesson): Promise<void> {
	if (!uid) return;
	const c = canonical(lesson);
	try {
		await (await getBackend()).removeLessonFromPlaylist(uid, downloadsPlaylistId(c.language), c.id);
	} catch {
		/* the playlist may not exist for downloads made by older app versions */
	}
}
