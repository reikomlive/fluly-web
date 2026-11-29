// Assembles the Firebase Hosting public folder from the adapter-node output:
//   build/client       -> _app/immutable/**, static files (favicons, images, robots.txt)
//   build/prerendered  -> every prerendered page as <path>.html (marketing pages and /lesson/<id>)
// Lesson `__data.json` files ARE included: in-app navigation to a lesson (a client-side transition, so the now-playing audio
// keeps playing) requests /lesson/<id>/__data.json, and it must be served statically, not by Cloud Run. Marketing pages are
// csr = false and never request one, so theirs are skipped, as are the .br/.gz copies (Hosting compresses on its own).
// Usage: node scripts/merge-into-hosting.mjs [out=hosting/public]   (env FLULY_BUILD_DIR, default build)
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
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
		if (/(^|\/)__data\.json$/.test(rel) && !rel.startsWith('lesson/')) continue;
		const dest = join(out, rel);
		mkdirSync(join(dest, '..'), { recursive: true });
		cpSync(src, dest);
		if (src.endsWith('.html')) pages++;
		if (rel.endsWith('__data.json')) data++;
	}
}
walk(`${buildDir}/prerendered`);
console.log(`hosting: ${out} (${pages} prerendered pages, ${data} lesson __data.json)`);
