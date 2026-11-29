// Writes of the playlist sheet (packages/shared_ui/lib/utils/playlist_helper_functions.dart `replacePlaylistLessonOrder` and
// `removeLessonFromPlaylist`, queued one after the other by `_PlaylistContentSheetState._queuePlaylistWrite`).
import { cleanLessonIds } from '$lib/domain/playlist';
import type { Backend } from '$lib/firebase/backend';

type PlaylistBackend = Pick<Backend, 'replacePlaylistLessonOrder' | 'removeLessonFromPlaylist'>;

/** A blank uid or playlist id is a silent no-op, as in Flutter. The ids are trimmed and de-duplicated before they are written. */
export async function replaceOrder(backend: PlaylistBackend, uid: string, playlistId: string, lessonIds: Iterable<string>): Promise<void> {
	if (uid.trim() === '' || playlistId.trim() === '') return;
	await backend.replacePlaylistLessonOrder(uid, playlistId, cleanLessonIds(lessonIds));
}

/** arrayRemove of the exact id; blank arguments are a silent no-op. */
export async function removeLesson(backend: PlaylistBackend, uid: string, playlistId: string, lessonId: string): Promise<void> {
	if (uid.trim() === '' || playlistId.trim() === '' || lessonId.trim() === '') return;
	await backend.removeLessonFromPlaylist(uid, playlistId, lessonId);
}

/**
 * `_queuePlaylistWrite`: operations run strictly one after the other, so the last tap is the last write. A failed operation does not stop the
 * ones after it. `onPending` gets the number of writes in flight; `onError` is called once per failure.
 */
export function createWriteQueue(onPending: (n: number) => void, onError: () => void): (op: () => Promise<void>) => Promise<boolean> {
	let chain: Promise<void> = Promise.resolve();
	let pending = 0;
	return async (op) => {
		onPending(++pending);
		const run = chain.then(op);
		chain = run.then(
			() => {},
			() => {}
		);
		try {
			await run;
			return true;
		} catch {
			onError();
			return false;
		} finally {
			onPending(--pending);
		}
	};
}
