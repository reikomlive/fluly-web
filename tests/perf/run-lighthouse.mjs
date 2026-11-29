// Lighthouse (mobile preset: Moto G Power emulation, simulated 4x CPU, 150 ms RTT, 1.6 Mbps) for the five
// comparison URLs, N runs each, cold cache, median reported. Budgets from plan 8.1 are enforced.
//
//   node tests/perf/run-lighthouse.mjs                       # SvelteKit: starts node build/index.js itself
//   TARGET=https://app.fluly.io node tests/perf/run-lighthouse.mjs --flutter   # live Flutter run (needs network)
//
// Env: RUNS (default 5), CHROME_PATH (default: macOS Google Chrome), PORT (default 4177), TARGET (default local).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

const RUNS = Number(process.env.RUNS ?? 5);
const PORT = Number(process.env.PORT ?? 4177);
const flutter = process.argv.includes('--flutter');
const target = process.env.TARGET ?? `http://localhost:${PORT}`;
const chromePath = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(chromePath)) {
	console.error(`Chrome not found at ${chromePath}. Set CHROME_PATH. Not reporting any numbers.`);
	process.exit(2);
}
const pages = JSON.parse(readFileSync('tests/perf/urls.json', 'utf8')).pages;
// Flutter has no /lesson/<id> shell with the same ids guaranteed to be bundled; same ids are used on both stacks.

let server = null;
if (!flutter && !process.env.TARGET) {
	server = spawn('node', ['build/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
	for (let i = 0; i < 50; i++) {
		try {
			if ((await fetch(target + '/robots.txt')).ok) break;
		} catch {
			/* not up yet */
		}
		await sleep(200);
	}
}

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const results = [];
for (const page of pages) {
	const runs = [];
	for (let i = 0; i < RUNS; i++) {
		const chrome = await chromeLauncher.launch({ chromePath, chromeFlags: ['--headless=new', '--no-sandbox'] });
		try {
			const r = await lighthouse(target + page.path, { port: chrome.port, output: 'json', logLevel: 'error', onlyCategories: ['performance', 'accessibility'] });
			const lhr = r.lhr;
			const reqs = lhr.audits['network-requests'].details.items;
			const sum = (type) => reqs.filter((x) => x.resourceType === type).reduce((s, x) => s + (x.transferSize ?? 0), 0);
			runs.push({
				lcp: lhr.audits['largest-contentful-paint'].numericValue,
				cls: lhr.audits['cumulative-layout-shift'].numericValue,
				tbt: lhr.audits['total-blocking-time'].numericValue,
				fcp: lhr.audits['first-contentful-paint'].numericValue,
				jsBytes: sum('Script'),
				cssBytes: sum('Stylesheet'),
				htmlBytes: sum('Document'),
				totalBytes: lhr.audits['total-byte-weight'].numericValue,
				perfScore: lhr.categories.performance.score,
				a11yScore: lhr.categories.accessibility.score
			});
		} finally {
			await chrome.kill();
		}
	}
	const keys = Object.keys(runs[0]);
	results.push({ ...page, runs: runs.length, median: Object.fromEntries(keys.map((k) => [k, median(runs.map((r) => r[k]))])) });
}
server?.kill();

const budgets = { lcp: 2000, cls: 0.1, jsBytes: 55 * 1024, cssBytes: 15 * 1024, htmlBytes: 60 * 1024 };
let fail = false;
console.log(`${flutter ? 'Flutter' : 'SvelteKit'} @ ${target}, median of ${RUNS} runs, mobile preset`);
for (const r of results) {
	const m = r.median;
	const problems = Object.entries(budgets).filter(([k, max]) => m[k] > max).map(([k]) => k);
	fail ||= problems.length > 0;
	console.log(
		`${problems.length ? 'FAIL' : 'PASS'}  ${r.name.padEnd(36)} LCP ${m.lcp.toFixed(0)}ms  CLS ${m.cls.toFixed(3)}  TBT ${m.tbt.toFixed(0)}ms  JS ${(m.jsBytes / 1024).toFixed(1)}KB  CSS ${(m.cssBytes / 1024).toFixed(1)}KB  HTML ${(m.htmlBytes / 1024).toFixed(1)}KB  perf ${(m.perfScore * 100).toFixed(0)}  a11y ${(m.a11yScore * 100).toFixed(0)}${problems.length ? '  over: ' + problems.join(',') : ''}`
	);
}
mkdirSync('tests/perf/results', { recursive: true });
const file = `tests/perf/results/${new Date().toISOString().slice(0, 10)}-${flutter ? 'flutter' : 'sveltekit'}.json`;
writeFileSync(file, JSON.stringify({ target, runs: RUNS, date: new Date().toISOString(), results }, null, 2));
console.log(`saved ${file}`);
process.exit(fail ? 1 : 0);
