import { sveltekit } from '@sveltejs/kit/vite';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// The Svelte and SvelteKit runtime modules every page needs (listed from the first-load graph of a lesson page). Putting them in one chunk
// turns ~25 small files into one: a lesson page makes fewer requests (each one carries about 300 bytes of headers).
// A module missing from the list simply stays in its own chunk; code that is only used lazily must not be added.
const FRAMEWORK = new Set<string>(JSON.parse(readFileSync(new URL('./scripts/framework-modules.json', import.meta.url), 'utf8')));
const frameworkChunk = (id: string): string | undefined => {
	const i = id.indexOf('node_modules/');
	return i >= 0 && FRAMEWORK.has(id.slice(i)) ? 'framework' : undefined;
};

export default defineConfig({
	plugins: [sveltekit()],
	build: { target: 'es2022', sourcemap: Boolean(process.env.SOURCEMAP), rollupOptions: { output: { manualChunks: frameworkChunk } } },
	test: {
		include: ['tests/unit/**/*.test.ts', 'src/**/*.test.ts'],
		environment: 'node',
		// The catalog test builds fixtures from ../fluly/assets, give it room.
		testTimeout: 120_000,
		hookTimeout: 120_000
	}
});
