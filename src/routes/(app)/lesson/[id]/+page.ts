import { browser, building } from '$app/environment';
import { error } from '@sveltejs/kit';
import { parseTatoebaId } from '$lib/domain/tatoeba-id';
import type { LessonView } from '$lib/domain/lesson-view';
import type { RemoteLesson } from '$lib/features/reader/public-lesson';

export type LessonPageData =
	| { id: string; lesson: LessonView; remote: null }
	/** Not bundled: read from Firestore in the browser (`remote`); null while server-rendering in dev, where the browser takes over. */
	| { id: string; lesson: null; remote: Promise<RemoteLesson> | null };

// Bundled lessons: /catalog/lessons/<id>.json (prerendered; inlined into the page at build time, a static file for in-app navigation).
// Anything else: Firestore, in the browser only. The promise is returned unawaited so the page shows its loading state at once.
export const load = async ({ params, fetch }): Promise<LessonPageData> => {
	const id = params.id;
	const res = await fetch(`/catalog/lessons/${encodeURIComponent(id)}.json`).catch(() => null);
	// (A body that is not JSON, such as an HTML page from a misconfigured rewrite, counts as "not bundled".)
	const bundled = res?.ok ? ((await res.json().catch(() => null)) as LessonView | null) : null;
	if (bundled) return { id, lesson: bundled, remote: null };
	if (!browser) {
		// Prerendering an id that is not bundled (a stale link): no page for it. Hosting serves the shell and the browser reads Firestore.
		if (building) error(404, 'This lesson was not found.');
		return { id, lesson: null, remote: null };
	}
	// A Tatoeba playlist episode is cut from the static sentence file of the person's language pair, never read from Firestore.
	if (parseTatoebaId(id)) return { id, lesson: null, remote: import('$lib/features/reader/tatoeba-lesson').then((m) => m.loadTatoebaLesson(id)) };
	return { id, lesson: null, remote: import('$lib/features/reader/public-lesson').then((m) => m.loadRemoteLesson(id)) };
};
