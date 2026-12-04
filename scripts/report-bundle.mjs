// Bundle report against the plan's budgets (8.1). Measures gzip sizes of the files a first-time visitor to
// /lesson/<id> downloads, and of each lazy chunk group. Exit code 1 when a budget is exceeded.
// Usage: node scripts/report-bundle.mjs [buildDir=build]
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const buildDir = process.argv[2] ?? 'build';
const client = join(buildDir, 'client');
const prerendered = join(buildDir, 'prerendered');
const sample = process.env.SAMPLE_LESSON ?? 'story_en_0001_a-very-tall-man';
const html = readFileSync(join(prerendered, 'lesson', `${sample}.html`), 'utf8');
const manifest = JSON.parse(readFileSync(`${process.env.KIT_OUT_DIR ?? '.svelte-kit'}/output/client/.vite/manifest.json`, 'utf8'));

const gz = (file) => gzipSync(readFileSync(join(client, file)), { level: 9 }).length;
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;

const refs = [...html.matchAll(/(?:href|import\()="?(\/_app\/immutable\/[^"')]+)/g)].map((m) => m[1].slice(1));
const initialJs = [...new Set(refs.filter((f) => f.endsWith('.js')))];
const initialCss = [...new Set(refs.filter((f) => f.endsWith('.css')))];
const initialJsGz = initialJs.reduce((s, f) => s + gz(f), 0);
const initialCssGz = initialCss.reduce((s, f) => s + gz(f), 0);

// Lazy groups: the transitive static imports of each dynamic entry, minus what is already initial.
const byFile = new Map(Object.entries(manifest).map(([k, v]) => [v.file, { key: k, ...v }]));
const keyOf = (k) => manifest[k];
function closure(key, seen = new Set()) {
	const v = keyOf(key);
	if (!v || seen.has(key)) return seen;
	seen.add(key);
	for (const i of v.imports ?? []) closure(i, seen);
	return seen;
}
function groupSize(entryKey) {
	const files = new Set();
	for (const k of closure(entryKey)) {
		const f = manifest[k].file;
		if (f.endsWith('.js') && !initialJs.includes(f)) files.add(f);
	}
	return { files: [...files], gz: [...files].reduce((s, f) => s + gz(f), 0) };
}
const find = (re) => Object.keys(manifest).find((k) => re.test(k));
const groups = {
	'playback (drivers + controller)': ['src/lib/features/playback/drivers.ts'],
	'word card': ['src/lib/features/vocab/WordCard.svelte', 'src/lib/features/vocab/translate.ts'],
	'sign-in dialog': ['src/lib/features/auth/SignInDialog.svelte'],
	'firebase auth': ['node_modules/firebase/auth/dist/esm/index.esm.js'],
	'firebase firestore': ['node_modules/firebase/firestore/dist/esm/index.esm.js'],
	'firebase app + real backend glue': ['src/lib/firebase/real-backend.ts', 'node_modules/firebase/app/dist/esm/index.esm.js']
};
const budgets = {
	'initial JS (gzip)': [initialJsGz, 58 * 1024],
	'initial CSS (gzip)': [initialCssGz, 15 * 1024]
};
const lazyBudget = { 'playback (drivers + controller)': 15, 'word card': 20, 'firebase auth': 60, 'firebase firestore': 180 };
const lines = [];
for (const [name, keys] of Object.entries(groups)) {
	const files = new Set();
	for (const k of keys.map((x) => (manifest[x] ? x : find(new RegExp(x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))))) {
		if (!k) continue;
		for (const f of groupSize(k).files) files.add(f);
	}
	const size = [...files].reduce((s, f) => s + gz(f), 0);
	lines.push([name, size, lazyBudget[name] ? lazyBudget[name] * 1024 : null]);
}

// Catalog data budgets (plan item: /home first render <= 40 KB gzip, any single catalog page <= 15 KB gzip).
const cardsRoot = 'static/catalog/cards';
let worstHome = { size: 0, lang: '' };
let worstPage = { size: 0, file: '' };
let worstWords = { size: 0, file: '' };
let worstAllWords = { size: 0, file: '' };
if (existsSync(cardsRoot)) {
	const gzf = (f) => gzipSync(readFileSync(f), { level: 9 }).length;
	for (const lang of readdirSync(cardsRoot).filter((l) => statSync(join(cardsRoot, l)).isDirectory())) {
		const d = join(cardsRoot, lang);
		let home = gzf(join(d, 'manifest.json')) + gzf(join(d, 'pool.json'));
		// all-words.json: every lesson's word counts for the recommender's coverage term; fetched in the background by learners with 15+ saved words.
		// Budget 600 KB (was 400): the Firestore lessons (data/firestore-lessons) add 200 words each to French, the largest, from 0.31 to 0.54 MB.
		if (existsSync(join(d, 'all-words.json'))) {
			const n = gzf(join(d, 'all-words.json'));
			if (n > worstAllWords.size) worstAllWords = { size: n, file: `${lang}/all-words.json` };
		}
		// words/<id>.json: one lesson's word list for the "% known" bar, fetched by a card when it is on screen (not first render).
		if (existsSync(join(d, 'words'))) {
			for (const f of readdirSync(join(d, 'words'))) {
				const n = gzf(join(d, 'words', f));
				if (n > worstWords.size) worstWords = { size: n, file: `${lang}/words/${f}` };
			}
		}
		// genre/<key>/ and course/<type>/ (the Home's genre and course rows) are fetched by a row near the screen, not at first render.
		const lazyFacets = ['genre', 'course'];
		for (const sec of readdirSync(d).filter((f) => f !== 'words' && statSync(join(d, f)).isDirectory())) {
			const dirs = lazyFacets.includes(sec) ? readdirSync(join(d, sec)).map((k) => `${sec}/${k}`) : [sec];
			for (const dir of dirs) {
				if (!lazyFacets.includes(sec)) home += gzf(join(d, dir, 'head.json'));
				for (const f of readdirSync(join(d, dir))) {
					const n = gzf(join(d, dir, f));
					if (n > worstPage.size) worstPage = { size: n, file: `${lang}/${dir}/${f}` };
				}
			}
		}
		if (home > worstHome.size) worstHome = { size: home, lang };
	}
	budgets['/home first-render data, worst language (gzip)'] = [worstHome.size, 40 * 1024];
	budgets['largest catalog page file (gzip)'] = [worstPage.size, 15 * 1024];
	// Every distinct word of the longest lesson (no cap, as Flutter's getLessonStats): fetched by one card, never on first render.
	budgets['largest card word list (gzip)'] = [worstWords.size, 16 * 1024];
	budgets['largest all-words.json (gzip, learners with 15+ saved words)'] = [worstAllWords.size, 600 * 1024];
}

// HTML: 95th percentile gzip size over every prerendered lesson page.
const lessonDir = join(prerendered, 'lesson');
const sizes = readdirSync(lessonDir)
	.filter((f) => f.endsWith('.html'))
	.map((f) => gzipSync(readFileSync(join(lessonDir, f)), { level: 9 }).length)
	.sort((a, b) => a - b);
const p95 = sizes[Math.floor(sizes.length * 0.95)];
budgets['lesson HTML p95 (gzip)'] = [p95, 60 * 1024];

let fail = false;
console.log(`Sample page: /lesson/${sample}`);
for (const [name, [size, max]] of Object.entries(budgets)) {
	const ok = size <= max;
	fail ||= !ok;
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(34)} ${kb(size).padStart(10)}  (budget ${kb(max)})`);
}
console.log(`      lesson HTML median / p95 / max ${kb(sizes[sizes.length >> 1])} / ${kb(p95)} / ${kb(sizes.at(-1))} over ${sizes.length} pages`);
console.log('Lazy chunk groups (not loaded before first interaction):');
for (const [name, size, max] of lines) {
	const ok = max === null || size <= max;
	// Lazy-chunk overruns are reported loudly but only fail the build with STRICT_LAZY=1 (budget raised to 180 KB).
	if (process.env.STRICT_LAZY) fail ||= !ok;
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(34)} ${kb(size).padStart(10)}  ${max ? `(budget ${kb(max)})` : '(no budget)'}`);
}
console.log(`Initial JS files: ${initialJs.length}; CSS files: ${initialCss.length}`);
process.exit(fail ? 1 : 0);
