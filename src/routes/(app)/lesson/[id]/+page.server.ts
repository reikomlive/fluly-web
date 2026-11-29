import { error } from '@sveltejs/kit';
import { toLessonView } from '$lib/domain/lesson-view';
import { getCatalogIds } from '$lib/server/catalog';
import { FirestoreUnavailableError } from '$lib/server/firestore-rest';
import { getPublicLesson } from '$lib/server/lesson-source';

// Bundled lessons are prerendered; everything else is rendered on demand (Cloud Run).
export const prerender = 'auto';

export const entries = () => getCatalogIds().map((id) => ({ id }));

const SSR_CACHE = 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400';

export const load = async ({ params, setHeaders }) => {
	let found;
	try {
		found = await getPublicLesson(params.id);
	} catch (e) {
		if (e instanceof FirestoreUnavailableError) {
			// Never cache an outage as a missing lesson.
			setHeaders({ 'cache-control': 'no-store' });
			error(503, 'Lessons are temporarily unavailable. Please try again.');
		}
		throw e;
	}
	if (!found) {
		setHeaders({ 'x-robots-tag': 'noindex', 'cache-control': 'public, max-age=60, s-maxage=60' });
		error(404, 'This lesson was not found.');
	}
	if (found.source !== 'catalog') setHeaders({ 'cache-control': SSR_CACHE });
	return { lesson: toLessonView(found.lesson), source: found.source };
};
