import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

// Real-backend integration suite: runs under `firebase emulators:exec` (see scripts/run-integration.mjs). Mode "integration" switches
// src/lib/firebase/real-backend.ts to the emulators and a demo project; production builds never contain that code.
export default defineConfig({
	plugins: [sveltekit()],
	test: {
		include: ['tests/integration/**/*.test.ts'],
		environment: 'node',
		setupFiles: ['tests/integration/setup.ts'],
		fileParallelism: false,
		testTimeout: 30_000,
		hookTimeout: 60_000
	}
});
