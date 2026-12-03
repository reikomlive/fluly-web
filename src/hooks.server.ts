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
	// App screens rendered in the browser (route group (spa)) prerender as an empty shell: keep them out of search results,
	// but let crawlers follow their links. Their content is personal (inbox, settings) or lives on public pages already.
	// The shared /_shell.html is left out: Hosting serves it for Firestore lessons and public profiles, which decide for themselves.
	const shell = event.route.id?.startsWith('/(app)/(spa)') === true && event.route.id !== '/(app)/(spa)/_shell';
	const response = await resolve(event, {
		transformPageChunk: ({ html }) => {
			const out = html.replace('%lang%', locale.code).replace('%dir%', locale.dir);
			return shell ? out.replace('<head>', '<head>\n\t\t<meta name="robots" content="noindex, follow" />') : out;
		}
	});
	for (const [k, v] of Object.entries(SECURITY_HEADERS)) response.headers.set(k, v);
	return response;
};
