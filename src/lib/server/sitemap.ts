import { getBlogPosts, getCommunityPosts } from './content';

const SITE = 'https://fluly.io';
export const LANGUAGES = [
	'english', 'french', 'spanish', 'german', 'italian', 'portuguese',
	'russian', 'chinese', 'japanese', 'korean', 'arabic', 'hindi', 'swahili'
] as const;
const LANGUAGE_PAGES = ['', '/immersion-guide', '/common-mistakes', '/resources'];

/** Every marketing URL path (the Astro build had the same 72). Extend when a marketing route is added. */
export async function marketingPaths(): Promise<Array<{ path: string; lastmod: string }>> {
	const today = new Date().toISOString();
	const posts = await getBlogPosts();
	const communities = await getCommunityPosts();
	const out: Array<{ path: string; lastmod: string }> = [
		'/', '/about', '/pricing', '/learn-more', '/features', '/blog', '/community',
		'/privacy', '/terms', '/cookies', '/language'
	].map((path) => ({ path, lastmod: today }));
	for (const l of LANGUAGES) for (const p of LANGUAGE_PAGES) out.push({ path: `/language/${l}${p}`, lastmod: today });
	for (const p of posts) out.push({ path: `/blog/${p.id}`, lastmod: p.date.toISOString() });
	for (const c of communities) out.push({ path: `/community/${c.id}`, lastmod: today });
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
    <priority>${p.path === '/' ? '1.0' : '0.8'}</priority>
  </url>`
		)
		.join('');
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}\n</urlset>`;
}

export function sitemapIndexXml(): string {
	return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${SITE}/sitemap-0.xml</loc></sitemap><sitemap><loc>${SITE}/sitemap-lessons.xml</loc></sitemap></sitemapindex>`;
}
