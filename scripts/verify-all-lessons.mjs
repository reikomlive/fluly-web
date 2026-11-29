// Acceptance: every catalog id returns 200 at /lesson/<id> with the title in <h1> and the first sentence in the
// raw HTML (no JavaScript). Usage: node scripts/verify-all-lessons.mjs [baseUrl]  (default http://localhost:4175). Run with: npx tsx scripts/verify-all-lessons.mjs
import { readFileSync } from 'node:fs';
import { catalogFileName } from '../src/lib/catalog-path';
import { smartChunks } from '../src/lib/domain/lesson';

const base = process.argv[2] ?? 'http://localhost:4175';
const ids = JSON.parse(readFileSync('.catalog/index.json', 'utf8')).ids;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let ok = 0;
const failures = [];
let next = 0;

async function worker() {
	while (next < ids.length) {
		const id = ids[next++];
		try {
			const lesson = JSON.parse(readFileSync(`.catalog/lessons/${catalogFileName(id)}`, 'utf8'));
			const res = await fetch(`${base}/lesson/${encodeURIComponent(id)}`, { redirect: 'manual' });
			const html = await res.text();
			const first = (smartChunks(lesson)[0] ?? '').trim();
			const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '';
			const problems = [];
			if (res.status !== 200) problems.push(`status ${res.status}`);
			if (!h1.includes(esc(lesson.title).slice(0, 40)) && !h1.includes(lesson.title.slice(0, 40))) problems.push('h1 title missing');
			if (first && !html.includes(esc(first).slice(0, 60)) && !html.includes(first.slice(0, 60))) problems.push('first sentence missing');
			if (problems.length) failures.push(`${id}: ${problems.join(', ')}`);
			else ok++;
		} catch (e) {
			failures.push(`${id}: ${e.message}`);
		}
	}
}
await Promise.all(Array.from({ length: 16 }, worker));
console.log(`ids: ${ids.length}, ok: ${ok}, failed: ${failures.length}`);
failures.slice(0, 25).forEach((f) => console.log('  FAIL ' + f));
process.exit(failures.length ? 1 : 0);
