import type { ParamMatcher } from '@sveltejs/kit';

// A translated blog language (/de/blog, /fr/blog/...): one of src/lib/blog-locales/*.json other than English. Matchers ship
// to the browser with the router, so this reads only the file names (a lazy glob's keys), never the locale texts.
const codes = new Set(
	Object.keys(import.meta.glob('../lib/blog-locales/*.json'))
		.map((p) => p.slice(p.lastIndexOf('/') + 1, -'.json'.length))
		.filter((c) => c !== 'en')
);

export const match: ParamMatcher = (param) => codes.has(param);
