// Blog languages. Each one is a file in src/lib/blog-locales/<code>.json (its name, text direction, date format and the page
// text around the articles); English is the source. Adding a language: run `npm run blog:translate -- --lang <code>`, which
// writes that file and the article translations (content/blog/<slug>/<code>.md). Nothing else needs to change.
//
// URLs: English stays at /blog and /blog/<slug> (also the hreflang x-default); every other language lives under its code,
// /<code>/blog and /<code>/blog/<slug>, so each version is its own indexable page in the searcher's language.

export interface BlogLocale {
	code: string;
	name: string;
	dir: 'ltr' | 'rtl';
	dateLocale: string;
	strings: Record<BlogStringKey, string>;
}

const files = import.meta.glob('./blog-locales/*.json', { eager: true, import: 'default' }) as Record<string, Omit<BlogLocale, 'code'>>;

export const SOURCE_LOCALE = 'en';

const all: BlogLocale[] = Object.entries(files)
	.map(([path, l]) => ({ ...l, code: path.slice(path.lastIndexOf('/') + 1, -'.json'.length) }))
	.sort((a, b) => (a.code === SOURCE_LOCALE ? -1 : b.code === SOURCE_LOCALE ? 1 : a.code.localeCompare(b.code)));

const byCode = new Map(all.map((l) => [l.code, l]));

/** Every blog language, English first. */
export const BLOG_LOCALES: readonly BlogLocale[] = all;
/** The translated languages (every code but English): the values the /[lang]/blog routes accept. */
export const TRANSLATED_LOCALES: readonly string[] = all.filter((l) => l.code !== SOURCE_LOCALE).map((l) => l.code);

export function blogLocale(code: string): BlogLocale {
	const l = byCode.get(code) ?? byCode.get(SOURCE_LOCALE);
	if (!l) throw new Error('src/lib/blog-locales/en.json is missing');
	return l;
}

export const isTranslatedLocale = (code: string): boolean => code !== SOURCE_LOCALE && byCode.has(code);

/** /blog, /blog/<slug>, /<code>/blog, /<code>/blog/<slug>. */
export function blogPath(locale: string, slug?: string): string {
	const base = locale === SOURCE_LOCALE ? '/blog' : `/${locale}/blog`;
	return slug ? `${base}/${slug}` : base;
}

/** The language a path is in, from its first segment (/de/blog/... is German); every other path is English. */
export function localeOfPath(pathname: string): BlogLocale {
	const m = /^\/([a-z]{2,3}(?:-[a-z0-9]+)?)\/blog(?:\/|$)/i.exec(pathname);
	return blogLocale(m && isTranslatedLocale(m[1]) ? m[1] : SOURCE_LOCALE);
}

export type BlogStringKey =
	| 'blogSeoTitle'
	| 'blogSeoDescription'
	| 'blogHeading'
	| 'blogIntro'
	| 'readArticle'
	| 'backToBlog'
	| 'readIn'
	| 'jumpToPractice'
	| 'practiceEyebrow'
	| 'practiceHeading'
	| 'practiceLead'
	| 'kindVideo'
	| 'kindAudio'
	| 'kindText'
	| 'minutes'
	| 'startLesson'
	| 'liveTitle'
	| 'liveText'
	| 'browseTitle'
	| 'browseText'
	| 'reviewTitle'
	| 'reviewText'
	| 'navLearn'
	| 'navFeatures'
	| 'navBlog'
	| 'navLanguages'
	| 'navCommunity'
	| 'footerLessons'
	| 'navPricing'
	| 'navAbout'
	| 'footerTagline'
	| 'footerProduct'
	| 'footerResources'
	| 'footerContact'
	| 'footerLegal'
	| 'footerPrivacy'
	| 'footerTerms'
	| 'footerCookies'
	| 'footerRights'
	| 'footerMadeWith'
	| 'ctaTitle'
	| 'ctaSubtitle'
	| 'ctaDownload'
	| 'ctaFeatures'
	| 'ctaNote';

/** A page text in the locale, English when a key is missing; `{n}` style placeholders are filled from `vars`. */
export function blogText(locale: string, key: BlogStringKey, vars: Record<string, string | number> = {}): string {
	const text = blogLocale(locale).strings[key] ?? blogLocale(SOURCE_LOCALE).strings[key] ?? key;
	return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** The site header's link labels in a language (the header itself stays free of the locale files: it also runs in the app). */
export function headerLabels(locale: string): HeaderLabels {
	const bt = (k: BlogStringKey) => blogText(locale, k);
	return {
		locale,
		learn: bt('navLearn'),
		features: bt('navFeatures'),
		blog: bt('navBlog'),
		blogHref: blogPath(locale),
		languages: bt('navLanguages'),
		community: bt('navCommunity'),
		pricing: bt('navPricing'),
		about: bt('navAbout')
	};
}

export interface HeaderLabels {
	locale: string;
	learn: string;
	features: string;
	blog: string;
	blogHref: string;
	languages: string;
	community: string;
	pricing: string;
	about: string;
}

export interface Alternate {
	/** BCP 47 code, or "x-default" for the English fallback. */
	hreflang: string;
	href: string;
}

/** hreflang links for a blog page available in `locales` (each version lists every version, itself included). */
export function blogAlternates(site: string, locales: readonly string[], slug?: string): Alternate[] {
	const out = locales.map((code) => ({ hreflang: code, href: `${site}${blogPath(code, slug)}` }));
	if (locales.includes(SOURCE_LOCALE)) out.push({ hreflang: 'x-default', href: `${site}${blogPath(SOURCE_LOCALE, slug)}` });
	return out;
}
