import type { Handle } from '@sveltejs/kit';

const SECURITY_HEADERS: Record<string, string> = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'strict-origin-when-cross-origin',
	'x-frame-options': 'SAMEORIGIN'
};

export const handle: Handle = async ({ event, resolve }) => {
	const { pathname } = event.url;

	// /lesson/<id>.html -> /lesson/<id> (Hosting does this with cleanUrls; the Node server does it here).
	const html = /^\/lesson\/(.+)\.html$/.exec(pathname);
	if (html) {
		return new Response(null, { status: 301, headers: { location: `/lesson/${html[1]}${event.url.search}` } });
	}
	// /lesson -> / (there is no lesson index)
	if (pathname === '/lesson') {
		return new Response(null, { status: 301, headers: { location: '/' } });
	}

	const response = await resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%lang%', 'en').replace('%dir%', 'ltr')
	});

	for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v);
	if (response.status === 404 && pathname.startsWith('/lesson/')) response.headers.set('x-robots-tag', 'noindex');
	return response;
};
