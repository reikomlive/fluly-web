import type { Handle } from '@sveltejs/kit';
import { localeOfPath } from '$lib/blog-i18n';

// Runs only at build time (prerendering) and in `vite dev`: production is static Firebase Hosting with no server. The HTML
// placeholders are filled here for every prerendered page. The redirects and headers are the dev-server copy of what the
// Hosting config does in production (cleanUrls, the `/lesson` redirect and the `headers` rules), so dev behaves the same.
const SECURITY_HEADERS: Record<string, string> = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'strict-origin-when-cross-origin',
	'x-frame-options': 'SAMEORIGIN'
};

export const handle: Handle = async ({ event, resolve }) => {
	const { pathname } = event.url;

	const html = /^\/lesson\/(.+)\.html$/.exec(pathname);
	if (html) return new Response(null, { status: 301, headers: { location: `/lesson/${html[1]}${event.url.search}` } });
	if (pathname === '/lesson') return new Response(null, { status: 301, headers: { location: '/' } });

	// Translated blog pages (/de/blog/...) declare their own language and direction; everything else is English.
	const locale = localeOfPath(pathname);
	const response = await resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%lang%', locale.code).replace('%dir%', locale.dir)
	});
	for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v);
	return response;
};
