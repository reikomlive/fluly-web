import type { Handle } from '@sveltejs/kit';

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

	const response = await resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%lang%', 'en').replace('%dir%', 'ltr')
	});
	for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v);
	return response;
};
