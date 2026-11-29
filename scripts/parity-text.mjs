// Compares visible text and key head metadata of every prerendered marketing page with the Astro build.
// Usage: node scripts/parity-text.mjs <astro-dist> [build/prerendered]
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const astro = process.argv[2];
const kit = process.argv[3] ?? 'build/prerendered';
const files = readFileSync('tests/parity/astro-html-files.txt', 'utf8').split('\n').filter(Boolean);

const text = (html) =>
	html
		.replace(/<script[\s\S]*?<\/script>/g, ' ')
		.replace(/<style[\s\S]*?<\/style>/g, ' ')
		.replace(/<!--[\s\S]*?-->/g, ' ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
		.replace(/\s+/g, ' ')
		.replace(' Skip to content ', ' ') // the only intended addition: an accessible skip link
		.trim();
const NAMED = { larr: '←', rarr: '→', mdash: '—', ndash: '–', hellip: '…', copy: '©', times: '×', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', check: '✓', middot: '·', bull: '•', apos: "'" };
const decode = (t) =>
	t
		.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
		.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
		.replace(/&([a-z]+);/gi, (m, n) => NAMED[n] ?? m);
const meta = (html, re) => (html.match(re) ?? [])[1] ?? '';
const head = (html) => ({
	title: meta(html, /<title>([^<]*)<\/title>/),
	desc: meta(html, /<meta name="description" content="([^"]*)"/),
	canonical: meta(html, /<link rel="canonical" href="([^"]*)"/),
	ogTitle: meta(html, /<meta property="og:title" content="([^"]*)"/),
	ogUrl: meta(html, /<meta property="og:url" content="([^"]*)"/),
	ld: [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.stringify(JSON.parse(m[1]))).join('|')
});

let bad = 0;
for (const f of files) {
	const rel = f.replace(/^\.\//, '');
	const path = rel === 'index.html' ? 'index.html' : rel.replace(/\/index\.html$/, '.html');
	const a = readFileSync(join(astro, rel), 'utf8');
	const kp = join(kit, path);
	if (!existsSync(kp)) { console.log('NO FILE', kp); bad++; continue; }
	const k = readFileSync(kp, 'utf8');
	const problems = [];
	const ha = head(a), hk = head(k);
	for (const key of Object.keys(ha)) if (ha[key] !== hk[key]) problems.push(`${key}: astro=${JSON.stringify(ha[key]).slice(0, 90)} kit=${JSON.stringify(hk[key]).slice(0, 90)}`);
	const ta = decode(text(a)), tk = decode(text(k));
	if (ta !== tk) {
		let i = 0; while (i < ta.length && ta[i] === tk[i]) i++;
		problems.push(`text differs at ${i}: astro="${ta.slice(Math.max(0, i - 30), i + 50)}" kit="${tk.slice(Math.max(0, i - 30), i + 50)}"`);
	}
	if (problems.length) { bad++; console.log(rel); problems.forEach((p) => console.log('   ' + p)); }
}
console.log(`pages compared: ${files.length}, pages with differences: ${bad}`);
process.exit(bad ? 1 : 0);
