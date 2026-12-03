import { error, json } from '@sveltejs/kit';
import { hasLessonText, toLessonView } from '$lib/domain/lesson-view';
import { getCatalogLesson } from '$lib/server/catalog';
import { lessonSeo } from '$lib/server/lesson-seo';

// One bundled lesson as its LessonView: /catalog/lessons/<id>.json, written at build time. The lesson page's load fetches it, so
// prerendering each /lesson/<id> page writes this file too (and inlines it in that page). In the browser, a 404 here is how the
// page knows the id is not bundled and must be read from Firestore. It lives outside /lesson/** on purpose: Hosting rewrites
// missing /lesson/** paths to the HTML shell, which would turn this 404 into a 200 with HTML.
export const prerender = true;

export const GET = ({ params }) => {
	const lesson = getCatalogLesson(params.id);
	if (!lesson) error(404, 'Not a bundled lesson');
	const view = toLessonView(lesson);
	// Search data only for indexable lessons (the rest are noindex pages).
	return json(hasLessonText(lesson) ? { ...view, seo: lessonSeo(lesson, view) } : view);
};
