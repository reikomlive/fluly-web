import { defineConfig, devices } from '@playwright/test';

const PORT = 4276;
// Uses the installed Google Chrome (no browser download). Set PW_CHANNEL= to use bundled Chromium.
const channel = process.env.PW_CHANNEL ?? 'chrome';

export default defineConfig({
	testDir: 'tests/e2e',
	testMatch: '**/*.spec.ts',
	fullyParallel: true,
	retries: 0,
	reporter: [['list']],
	// Service workers are blocked by default so page.route() mocks keep working; tests/e2e/service-worker.spec.ts turns them on.
	use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', serviceWorkers: 'block', ...devices['Desktop Chrome'], channel },
	webServer: [
		{
			command: 'node tests/e2e/mock-servers.mjs',
			port: 4390,
			reuseExistingServer: true
		},
		{
			// e2e build: fixture catalog, fake Firebase backend (mode "e2e" only), mock Firestore REST for SSR.
			command:
				'npx tsx tests/e2e/make-catalog.ts && CATALOG_DIR=.catalog-e2e BUILD_DIR=build-e2e-a KIT_OUT_DIR=.svelte-kit-e2e-a npx vite build --mode e2e > /dev/null 2>&1 && ' +
				`CATALOG_DIR=.catalog-e2e FIRESTORE_REST_BASE=http://localhost:4390/v1/projects/lingua-flowy/databases/\\(default\\)/documents PORT=${PORT} node build-e2e-a/index.js`,
			port: PORT,
			timeout: 240_000,
			reuseExistingServer: !process.env.CI
		}
	]
});
