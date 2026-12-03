// The public lesson directory: every indexable catalog lesson grouped by language, for /lessons, /lessons/<language>, the
// language guides, the lesson pages' breadcrumbs, llms.txt and the sitemap. Built once per build from the catalog.
// Languages are keyed by an English slug (/lessons/french), so codes that name one language (lgg and lgg-official, tw-asan
// and fat for Akan) share one page.
import { getCatalogLesson, getIndexableCatalogIds } from './catalog';
import { lessonCard } from './content';
import type { BlogLesson } from './content';

const display = new Intl.DisplayNames(['en'], { type: 'language' });

// Codes the platform's language data does not name (mostly East and West African languages in the catalog).
const NAMES: Record<string, string> = {
	nuj: 'Lunyole',
	lwg: 'Luwanga',
	lgg: 'Lugbara',
	myx: 'Lumasaaba',
	tuv: 'Turkana',
	luc: 'Aringa',
	adh: 'Dhopadhola',
	kpz: 'Kupsabiny',
	tsc: 'Xitswa',
	ttj: 'Rutooro',
	lko: 'Olukhayo',
	toi: 'Chitonga',
	dag: 'Dagbani',
	dga: 'Dagaare',
	gjn: 'Gonja',
	keo: 'Kakwa',
	zne: 'Zande',
	anu: 'Anuak',
	kwn: 'Kwangali',
	laj: 'Lango',
	xsm: 'Kasem',
	mhw: 'Mbukushu',
	alz: 'Alur',
	cce: 'Chopi',
	kdj: 'Karamojong',
	koo: 'Konzo',
	mhi: "Ma'di",
	nle: 'Lunyala',
	nyu: 'Nyungwe',
	toh: 'Gitonga',
	mas: 'Maasai',
	lg: 'Luganda',
	fat: 'Akan',
	tw: 'Akan'
};

/** The language's English name (falls back to the code). */
export function languageName(code: string): string {
	if (NAMES[code]) return NAMES[code];
	const base = code.split('-')[0];
	if (NAMES[base]) return NAMES[base];
	try {
		const n = display.of(base);
		return n && n.toLowerCase() !== base.toLowerCase() ? n : code;
	} catch {
		return code;
	}
}

export const slugify = (name: string) =>
	name
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');

export const languageSlug = (code: string) => slugify(languageName(code));

/** A language gets its own directory page from this many indexable lessons (fewer is a thin page: they stay on /lessons). */
export const MIN_LESSONS_FOR_PAGE = 3;

const LEVEL_ORDER: Record<string, number> = { beginner: 0, intermediate: 1, advanced: 2 };

export interface DirectoryLesson extends BlogLesson {
	difficulty: string;
	genre: string;
	series: string | null;
}

export interface DirectoryLanguage {
	slug: string;
	name: string;
	codes: string[];
	lessons: DirectoryLesson[];
	/** Has its own /lessons/<slug> page. */
	hasPage: boolean;
	/** Lessons per level, in level order. */
	levels: Array<{ level: string; count: number }>;
}

let cache: DirectoryLanguage[] | null = null;

/** Every language with indexable lessons, most lessons first. */
export function lessonDirectory(): DirectoryLanguage[] {
	if (cache) return cache;
	const bySlug = new Map<string, DirectoryLanguage>();
	for (const id of getIndexableCatalogIds()) {
		const l = getCatalogLesson(id);
		if (!l) continue;
		const slug = languageSlug(l.language);
		let lang = bySlug.get(slug);
		if (!lang) {
			lang = { slug, name: languageName(l.language), codes: [], lessons: [], hasPage: false, levels: [] };
			bySlug.set(slug, lang);
		}
		if (!lang.codes.includes(l.language)) lang.codes.push(l.language);
		const card = lessonCard(l);
		lang.lessons.push({ ...card, languageName: lang.name, difficulty: (l.difficulty || 'intermediate').toLowerCase(), genre: l.genre ?? '', series: l.seriesTitle?.trim() || null });
	}
	cache = [...bySlug.values()]
		.map((lang) => {
			lang.lessons.sort((a, b) => (LEVEL_ORDER[a.difficulty] ?? 1) - (LEVEL_ORDER[b.difficulty] ?? 1) || a.title.localeCompare(b.title));
			const counts = new Map<string, number>();
			for (const x of lang.lessons) counts.set(x.difficulty, (counts.get(x.difficulty) ?? 0) + 1);
			lang.levels = [...counts.entries()].sort((a, b) => (LEVEL_ORDER[a[0]] ?? 1) - (LEVEL_ORDER[b[0]] ?? 1)).map(([level, count]) => ({ level, count }));
			lang.hasPage = lang.lessons.length >= MIN_LESSONS_FOR_PAGE;
			return lang;
		})
		.sort((a, b) => b.lessons.length - a.lessons.length || a.name.localeCompare(b.name));
	return cache;
}

export function directoryLanguage(slug: string): DirectoryLanguage | null {
	return lessonDirectory().find((l) => l.slug === slug) ?? null;
}

/** The directory page of a lesson's language, or null when that language has no page of its own. */
export function directoryFor(code: string): { name: string; href: string; count: number } | null {
	const lang = directoryLanguage(languageSlug(code));
	return lang ? { name: lang.name, href: lang.hasPage ? `/lessons/${lang.slug}` : '/lessons', count: lang.lessons.length } : null;
}

/** A few lessons to show on a guide: beginner first, with a picture when possible, mixed kinds. */
export function sampleLessons(slug: string, n = 4): DirectoryLesson[] {
	const lang = directoryLanguage(slug);
	if (!lang) return [];
	const pool = [...lang.lessons].sort((a, b) => Number(!!b.image) - Number(!!a.image) || (LEVEL_ORDER[a.difficulty] ?? 1) - (LEVEL_ORDER[b.difficulty] ?? 1));
	const out: DirectoryLesson[] = [];
	for (const kind of ['video', 'audio', 'text'] as const) {
		const hit = pool.find((x) => x.kind === kind && !out.includes(x));
		if (hit) out.push(hit);
	}
	for (const x of pool) {
		if (out.length >= n) break;
		if (!out.includes(x)) out.push(x);
	}
	return out.slice(0, n);
}
