// Assembles the Firebase Hosting public folder from the adapter-static output (svelte.config.js):
//   build/client       -> _app/** (immutable assets, version.json), static files (favicons, images, robots.txt, catalog cards)
//   build/prerendered  -> every prerendered page as <path>.html (marketing pages, /lesson/<id>, /_shell) and the bundled lesson
//                         data /catalog/lessons/<id>.json that in-app lesson navigation fetches, and _app/env.js
// No route has a server `load` that the browser calls: the only __data.json files are those of csr = false marketing pages, which
// never request them, so all are skipped, as are any .br/.gz copies (Hosting compresses on its own).
// Usage: node scripts/merge-into-hosting.mjs [out=hosting/public]   (env FLULY_BUILD_DIR, default build)
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const out = process.argv[2] ?? 'hosting/public';
const buildDir = process.env.FLULY_BUILD_DIR ?? 'build';
for (const need of [`${buildDir}/client`, `${buildDir}/prerendered`]) {
	if (!existsSync(need)) throw new Error(`${need} is missing. Run "npm run build" first.`);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(`${buildDir}/client`, out, { recursive: true, filter: (src) => !/\.(br|gz)$/.test(src) && !src.endsWith('.vite') });

let pages = 0;
let data = 0;
function walk(dir) {
	for (const name of readdirSync(dir)) {
		const src = join(dir, name);
		if (statSync(src).isDirectory()) {
			walk(src);
			continue;
		}
		const rel = relative(`${buildDir}/prerendered`, src).split('\\').join('/');
		if (/\.(br|gz)$/.test(src)) continue;
		if (/(^|\/)__data\.json$/.test(rel)) continue;
		const dest = join(out, rel);
		mkdirSync(join(dest, '..'), { recursive: true });
		cpSync(src, dest);
		if (src.endsWith('.html')) pages++;
		if (rel.startsWith('catalog/lessons/')) data++;
	}
}
walk(`${buildDir}/prerendered`);
// The shell is rendered in the browser (ssr = false), so its own <svelte:head> robots tag is never in the raw HTML. Hosting answers every
// rewritten URL (/lesson/**, /profile/**, ...) with this file and status 200, so a crawler that does not run scripts, or that reads the
// raw HTML first, would index a blank page. The tag goes in here, with an id: the app layout removes it once the browser has resolved the
// real route, which then sets its own head (src/routes/(app)/+layout.svelte). Crawlers see noindex in the raw HTML and nothing else.
const shell = join(out, '_shell.html');
if (existsSync(shell)) {
	const html = readFileSync(shell, 'utf8');
	if (!html.includes('id="shell-robots"')) {
		if (/<head[^>]*>/.test(html)) writeFileSync(shell, html.replace(/<head[^>]*>/, (h) => `${h}<meta name="robots" content="noindex" id="shell-robots">`));
		else console.warn('WARN _shell.html has no <head>: the noindex tag was not added (tests/e2e/lesson.spec.ts checks the raw HTML)');
	}
}
// `$env/dynamic/public` is read from /_app/env.js; without it the app does not start. adapter-static already writes it at build time
// (build/prerendered/_app/env.js, copied above); it is written again here from the PUBLIC_ variables (.env, then the process environment) so the
// folder carries the values of the environment that assembles it. Only PUBLIC_ values are ever written: they are public by definition.
const publicEnv = {};
if (existsSync('.env')) {
	for (const line of readFileSync('.env', 'utf8').split('\n')) {
		const m = /^(PUBLIC_[A-Z0-9_]+)=(.*)$/.exec(line.trim());
		if (m) publicEnv[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
	}
}
for (const [k, v] of Object.entries(process.env)) if (k.startsWith('PUBLIC_') && v !== undefined) publicEnv[k] = v;
mkdirSync(`${out}/_app`, { recursive: true });
writeFileSync(`${out}/_app/env.js`, `export const env=${JSON.stringify(publicEnv)}\n`);
console.log(`hosting: ${out} (${pages} prerendered pages, ${data} bundled lesson JSON files)`);
