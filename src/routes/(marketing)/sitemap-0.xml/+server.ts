import { sitemapXml } from '$lib/server/sitemap';

export const prerender = true;
export const GET = async () =>
	new Response(await sitemapXml(), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
