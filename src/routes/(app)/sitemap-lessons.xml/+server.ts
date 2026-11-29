import { getIndexableCatalogIds } from '$lib/server/catalog';

export const prerender = true;

export const GET = () => {
	const urls = getIndexableCatalogIds()
		.map((id) => `\n  <url><loc>https://fluly.io/lesson/${encodeURIComponent(id)}</loc></url>`)
		.join('');
	return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}\n</urlset>`, {
		headers: { 'Content-Type': 'application/xml; charset=utf-8' }
	});
};
