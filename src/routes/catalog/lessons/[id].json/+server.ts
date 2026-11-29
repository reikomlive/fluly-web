import { error, json } from '@sveltejs/kit';
import { toLessonView } from '$lib/domain/lesson-view';
import { getCatalogLesson } from '$lib/server/catalog';

// One bundled lesson as its LessonView: /catalog/lessons/<id>.json, written at build time. The lesson page's load fetches it, so
// prerendering each /lesson/<id> page writes this file too (and inlines it in that page). In the browser, a 404 here is how the
// page knows the id is not bundled and must be read from Firestore. It lives outside /lesson/** on purpose: Hosting rewrites
// missing /lesson/** paths to the HTML shell, which would turn this 404 into a 200 with HTML.
export const prerender = true;

export const GET = ({ params }) => {
	const lesson = getCatalogLesson(params.id);
	if (!lesson) error(404, 'Not a bundled lesson');
	return json(toLessonView(lesson));
};
