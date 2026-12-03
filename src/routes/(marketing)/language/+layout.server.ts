import { directoryLanguage, sampleLessons } from '$lib/server/lesson-directory';

// The language guides (/language/<language>/...) show real lessons of their language and link to all of them (/lessons/<language>).
export const load = ({ url }) => {
	const slug = url.pathname.split('/')[2];
	const lang = slug ? directoryLanguage(slug) : null;
	if (!lang) return { guideLessons: null };
	return {
		guideLessons: {
			name: lang.name,
			href: lang.hasPage ? `/lessons/${lang.slug}` : '/lessons',
			count: lang.lessons.length,
			lessons: sampleLessons(lang.slug, 4)
		}
	};
};
