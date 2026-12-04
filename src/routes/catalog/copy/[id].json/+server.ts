import { error, json } from '@sveltejs/kit';
import { lessonToMap } from '$lib/domain/lesson';
import { getCatalogIds, getCatalogLesson } from '$lib/server/catalog';

// One bundled lesson as the whole document Flutter's LessonModel.toMap writes: /catalog/copy/<id>.json, read only by Save & Copy
// (the copy keeps the series, source, originality, metadata, original content and transcript that the slim LessonView leaves out).
// Not under /lesson/**, so a missing file is a real 404 (Hosting rewrites missing /lesson/** paths to the HTML shell).
export const prerender = true;
export const entries = () => getCatalogIds().map((id) => ({ id }));

export const GET = ({ params }) => {
	const lesson = getCatalogLesson(params.id);
	if (!lesson) error(404, 'Not a bundled lesson');
	return json(lessonToMap(lesson));
};
