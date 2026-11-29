// URL parity: every URL of the Astro build (tests/parity/astro-sitemap-0.xml + the Astro HTML file list)
// must exist in the SvelteKit prerendered output. Exit code 1 on any missing URL.
// Usage: node scripts/parity-check.mjs [build/prerendered]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2] ?? 'build/prerendered';

function walk(dir) {
	const out = [];
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) out.push(...walk(p));
		else out.push(p);
	}
	return out;
}

const built = new Set();
for (const file of walk(root)) {
	const rel = '/' + relative(root, file).split('\\').join('/');
	if (rel.endsWith('.html')) {
		const path = rel === '/index.html' ? '/' : rel.replace(/\.html$/, '').replace(/\/index$/, '');
		built.add(path);
	} else {
		built.add(rel); // sitemap.xml, robots, ...
	}
}

const norm = (u) => {
	const path = new URL(u).pathname;
	return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
};

const baselineLocs = [...readFileSync('tests/parity/astro-sitemap-0.xml', 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => norm(m[1]));
const baselineHtml = readFileSync('tests/parity/astro-html-files.txt', 'utf8')
	.split('\n')
	.filter(Boolean)
	.map((f) => '/' + f.replace(/^\.\//, '').replace(/index\.html$/, '').replace(/\/$/, ''))
	.map((p) => (p === '' ? '/' : p));
const baselineAssets = ['/sitemap.xml', '/sitemap-index.xml', '/sitemap-0.xml'];

const expected = [...new Set([...baselineLocs, ...baselineHtml, ...baselineAssets])].sort();
const missing = expected.filter((u) => !built.has(u));
const extra = [...built].filter((u) => !expected.includes(u)).sort();

console.log(`baseline URLs: ${expected.length}, prerendered paths: ${built.size}`);
console.log(`missing: ${missing.length}`);
for (const m of missing) console.log('  MISSING ' + m);
console.log(`extra (not in baseline, informational): ${extra.length}`);
for (const e of extra.slice(0, 20)) console.log('  extra ' + e);
process.exit(missing.length ? 1 : 0);
