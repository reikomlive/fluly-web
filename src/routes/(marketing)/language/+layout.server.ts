import { directoryLanguage, sampleLessons } from '$lib/server/lesson-directory';
import { LANGUAGES } from '$lib/server/sitemap';

const GUIDES = [
	{ path: '', label: (n: string) => `${n} hub` },
	{ path: '/immersion-guide', label: (n: string) => `${n} immersion guide` },
	{ path: '/common-mistakes', label: (n: string) => `${n}: common mistakes` },
	{ path: '/resources', label: (n: string) => `${n} resources` }
];
const title = (slug: string) => slug.charAt(0).toUpperCase() + slug.slice(1);

/** Links between the guides, so each one is reachable from more than its own hub: the other pages of this language, and the same page in every other language. */
function guideLinks(slug: string, rest: string) {
	if (!(LANGUAGES as readonly string[]).includes(slug)) return null;
	const kind = GUIDES.find((g) => g.path === rest);
	if (!kind) return null;
	return {
		name: title(slug),
		sameLanguage: GUIDES.filter((g) => g !== kind).map((g) => ({ href: `/language/${slug}${g.path}`, label: g.label(title(slug)) })),
		otherLanguages: LANGUAGES.filter((l) => l !== slug).map((l) => ({ href: `/language/${l}${kind.path}`, label: kind.label(title(l)) }))
	};
}

// The language guides (/language/<language>/...) show real lessons of their language and link to all of them (/lessons/<language>).
export const load = ({ url }) => {
	const [, , slug = '', ...tail] = url.pathname.replace(/\/$/, '').split('/');
	const links = slug ? guideLinks(slug, tail.length ? `/${tail.join('/')}` : '') : null;
	const lang = slug ? directoryLanguage(slug) : null;
	if (!lang) return { guideLessons: null, guideLinks: links };
	return {
		guideLessons: {
			name: lang.name,
			href: lang.hasPage ? `/lessons/${lang.slug}` : '/lessons',
			count: lang.lessons.length,
			lessons: sampleLessons(lang.slug, 4)
		},
		guideLinks: links
	};
};
