import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		// Separate output folders let builds and e2e runs coexist with a running dev server.
		outDir: process.env.KIT_OUT_DIR ?? '.svelte-kit',
		// Static output only (no server at runtime): pages in <build>/prerendered, client files and static/ in <build>/client.
		// scripts/merge-into-hosting.mjs assembles the Hosting folder from both. strict is off only for the parameterised browser-only
		// screens (prerender = false: there is no id list), which Hosting serves through the /_shell.html rewrite.
		// tests/unit/shell.test.ts fails if any other route is left without a static page.
		adapter: adapter({
			pages: `${process.env.BUILD_DIR ?? 'build'}/prerendered`,
			assets: `${process.env.BUILD_DIR ?? 'build'}/client`,
			precompress: false,
			strict: false
		}),
		prerender: {
			// Default entries ('*'): every route without params, plus each route's entries().
			// The Astro site already linked to a few missing pages (for example /help). Those stay warnings
			// (reported in the build log); any other failure stops the build.
			handleHttpError: ({ path, status, referrer, message }) => {
				if (status === 404 && referrer) {
					console.warn(`WARN broken link ${path} (linked from ${referrer})`);
					return;
				}
				throw new Error(`Prerender ${path} failed with ${status}: ${message}`);
			},
			concurrency: 8
		},
		alias: { $content: 'content' },
		// Registered by hand (src/lib/features/offline/register.ts) after the page has loaded and gone idle.
		serviceWorker: { register: false },
		paths: { relative: false }
	}
};

export default config;
