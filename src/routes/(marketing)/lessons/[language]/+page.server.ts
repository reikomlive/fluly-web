import { error } from '@sveltejs/kit';
import { directoryLanguage, lessonDirectory } from '$lib/server/lesson-directory';
import { LANGUAGES } from '$lib/server/sitemap';
import { getCommunityPosts } from '$lib/server/content';

export const prerender = true;

export const entries = () => lessonDirectory().filter((l) => l.hasPage).map((l) => ({ language: l.slug }));

export const load = async ({ params }) => {
	const lang = directoryLanguage(params.language);
	if (!lang || !lang.hasPage) error(404, 'No lessons for this language yet.');
	const guide = (LANGUAGES as readonly string[]).includes(lang.slug) ? `/language/${lang.slug}` : null;
	const group = (await getCommunityPosts()).find((c) => c.id === `learn-${lang.slug}`);
	return {
		slug: lang.slug,
		name: lang.name,
		code: lang.codes[0],
		levels: lang.levels,
		guide,
		group: group ? `/community/${group.id}` : null,
		lessons: lang.lessons.map((x) => ({ id: x.id, title: x.title, difficulty: x.difficulty, level: x.level, kind: x.kind, minutes: x.minutes, series: x.series }))
	};
};
