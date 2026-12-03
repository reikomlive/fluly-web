import { getAllBlogPosts, getCommunityPosts } from './content';
import { lessonDirectory } from './lesson-directory';
import { BLOG_LOCALES, blogAlternates, blogPath, type Alternate } from '../blog-i18n';

const SITE = 'https://fluly.io';
export const LANGUAGES = [
	'english', 'french', 'spanish', 'german', 'italian', 'portuguese',
	'russian', 'chinese', 'japanese', 'korean', 'arabic', 'hindi', 'swahili'
] as const;
const LANGUAGE_PAGES = ['', '/immersion-guide', '/common-mistakes', '/resources'];

/** Every marketing URL path (the Astro build had the same 72). Extend when a marketing route is added. */
export async function marketingPaths(): Promise<Array<{ path: string; lastmod: string; alternates?: Alternate[] }>> {
	const today = new Date().toISOString();
	const communities = await getCommunityPosts();
	const out: Array<{ path: string; lastmod: string; alternates?: Alternate[] }> = [
		'/', '/about', '/pricing', '/learn-more', '/features', '/blog', '/community',
		'/privacy', '/terms', '/cookies', '/language', '/lessons'
	].map((path) => ({ path, lastmod: today }));
	for (const l of LANGUAGES) for (const p of LANGUAGE_PAGES) out.push({ path: `/language/${l}${p}`, lastmod: today });
	// Every language version of the blog, each with hreflang links to its siblings (Google reads them from the sitemap too).
	const all = await getAllBlogPosts();
	const blogLocales = BLOG_LOCALES.map((l) => l.code).filter((code) => all.some((p) => p.locale === code));
	const index = out.find((p) => p.path === '/blog');
	if (index) index.alternates = blogAlternates(SITE, blogLocales);
	for (const code of blogLocales) if (code !== 'en') out.push({ path: blogPath(code), lastmod: today, alternates: blogAlternates(SITE, blogLocales) });
	for (const p of all) out.push({ path: blogPath(p.locale, p.id), lastmod: p.date.toISOString(), alternates: p.locales.length > 1 ? blogAlternates(SITE, p.locales, p.id) : undefined });
	for (const c of communities) out.push({ path: `/community/${c.id}`, lastmod: today });
	// The lesson directory: one page per language with enough lessons (the lessons themselves are in sitemap-lessons.xml).
	for (const l of lessonDirectory()) if (l.hasPage) out.push({ path: `/lessons/${l.slug}`, lastmod: today });
	return out;
}

export async function sitemapXml(): Promise<string> {
	const pages = await marketingPaths();
	const urls = pages
		.map(
			(p) => `
  <url>
    <loc>${SITE}${p.path === '/' ? '' : p.path}</loc>
    <lastmod>${p.lastmod.split('T')[0]}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>${p.path === '/' ? '1.0' : '0.8'}</priority>${(p.alternates ?? []).map((a) => `\n    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${a.href}"/>`).join('')}
  </url>`
		)
		.join('');
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls}\n</urlset>`;
}

export function sitemapIndexXml(): string {
	return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${SITE}/sitemap-0.xml</loc></sitemap><sitemap><loc>${SITE}/sitemap-lessons.xml</loc></sitemap></sitemapindex>`;
}
