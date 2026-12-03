import { lessonDirectory } from '$lib/server/lesson-directory';

export const prerender = true;

export const load = () => {
	const all = lessonDirectory();
	return {
		total: all.reduce((n, l) => n + l.lessons.length, 0),
		languages: all.filter((l) => l.hasPage).map((l) => ({ slug: l.slug, name: l.name, count: l.lessons.length, levels: l.levels })),
		// Languages with only a lesson or two: linked straight to their lessons.
		more: all
			.filter((l) => !l.hasPage)
			.map((l) => ({ name: l.name, lessons: l.lessons.map((x) => ({ id: x.id, title: x.title })) }))
	};
};
