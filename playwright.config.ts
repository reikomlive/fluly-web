import { defineConfig, devices } from '@playwright/test';

// One clock for the test runner and the browser. Node's bundled time zone data can disagree with Chrome's (on this Mac,
// Africa/Casablanca is UTC+1 in Node and UTC+0 in Chrome), and then a test that seeds "today" from Node fails for the hour
// in which the two dates differ. The app itself computes every date in the browser, so it never sees this mismatch.
process.env.TZ = 'UTC';

const PORT = 4176;
// Uses the installed Google Chrome (no browser download). Set PW_CHANNEL= to use bundled Chromium.
const channel = process.env.PW_CHANNEL ?? 'chrome';

export default defineConfig({
	testDir: 'tests/e2e',
	testMatch: '**/*.spec.ts',
	fullyParallel: true,
	retries: 0,
	reporter: [['list']],
	// Service workers are blocked by default so page.route() mocks keep working; tests/e2e/service-worker.spec.ts turns them on.
	use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', serviceWorkers: 'block', ...devices['Desktop Chrome'], timezoneId: 'UTC', channel },
	webServer: [
		{
			command: 'node tests/e2e/mock-servers.mjs',
			port: 4390,
			reuseExistingServer: true
		},
		{
			// e2e build: fixture catalog, fake Firebase backend (mode "e2e" only), the browser's Firestore REST reads pointed at the mock
			// server. Served exactly as production is: static files under the real Hosting config (scripts/serve-hosting.mjs), no app server.
			command:
				'npx tsx tests/e2e/make-catalog.ts && CATALOG_DIR=.catalog-e2e BUILD_DIR=build-e2e KIT_OUT_DIR=.svelte-kit-e2e ' +
				'VITE_FIRESTORE_REST_BASE=http://localhost:4390/v1/projects/lingua-flowy/databases/\\(default\\)/documents npx vite build --mode e2e > /dev/null 2>&1 && ' +
				// The wallet function is on (as in .env.example) whatever .env says: tests/e2e/helpers.ts mocks it, and no test reaches Supabase.
				'PUBLIC_WALLET_FUNCTION=true FLULY_BUILD_DIR=build-e2e node scripts/merge-into-hosting.mjs build-e2e/hosting && ' +
				`node scripts/serve-hosting.mjs --config hosting/firebase.proposed.json --public build-e2e/hosting --port ${PORT}`,
			port: PORT,
			timeout: 240_000,
			reuseExistingServer: !process.env.CI
		}
	]
});
