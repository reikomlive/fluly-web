// Builds the data of the Tatoeba playlists on the Home (see src/lib/domain/tatoeba-playlists.ts): for every pair file of the Fluly releases and each
// direction (native, target), the sentences each difficulty band keeps. Like TatoebaPlaylistFactory's isolate, a pair file is read from the top until
// every band of both directions is full (pageSize * maxParts sentences) or the file ends; the download stops there.
//   npm run tatoeba-playlists   (part of `prebuild`; offline or failing downloads only warn, unless STRICT_TATOEBA=1)
// Output: static/tatoeba/playlists/<native>_<target>.json (app language codes) and static/tatoeba/playlists/index.json. Cache: .cache/tatoeba-playlists.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { TATOEBA_CODES } from '../src/lib/domain/tatoeba';
import { bucketRow, bucketsFull, emptyBuckets, type Buckets, type PlaylistFile } from '../src/lib/domain/tatoeba-playlists';
import { allPairs, findBatch, streamRows, urlOf } from './lib/tatoeba-source';

const OUT = 'static/tatoeba/playlists';
const CACHE = '.cache/tatoeba-playlists';
/** Rows read per pair at most (a safety stop for a file that never fills a band; Flutter reads to the end). */
const MAX_ROWS = Number(process.env.TATOEBA_PLAYLIST_MAX_ROWS ?? 400_000);
/** Bump when the selection changes, so cached files are rebuilt. */
const CACHE_VERSION = 1;
const strict = process.env.STRICT_TATOEBA === '1';
const LIMIT = Number(process.env.TATOEBA_PAIRS ?? 0) || Infinity;

const appCode = (tatoeba: string): string | undefined => Object.entries(TATOEBA_CODES).find(([, c]) => c === tatoeba)?.[0];

type Directions = Record<string, PlaylistFile>;

async function readPair(pair: string, batch: number): Promise<{ directions: Directions; rows: number }> {
	const [codeA, codeB] = pair.split('_');
	const [a, b] = [appCode(codeA)!, appCode(codeB)!];
	// native a, target b and the reverse: both read the same rows
	const dirs: Array<{ key: string; native: string; target: string; buckets: Buckets }> = [
		{ key: `${a}_${b}`, native: a, target: b, buckets: emptyBuckets() },
		{ key: `${b}_${a}`, native: b, target: a, buckets: emptyBuckets() }
	];
	let rows = 0;
	for await (const row of streamRows(urlOf(batch, pair))) {
		rows++;
		for (const d of dirs) bucketRow(row, d.buckets, d.target);
		if (dirs.every((d) => bucketsFull(d.buckets)) || rows >= MAX_ROWS) break;
	}
	return { directions: Object.fromEntries(dirs.map((d) => [d.key, d.buckets])), rows };
}

async function main(): Promise<void> {
	mkdirSync(CACHE, { recursive: true });
	mkdirSync(OUT, { recursive: true });
	const releasesFile = '.cache/tatoeba/releases.json';
	mkdirSync('.cache/tatoeba', { recursive: true });
	const known: Record<string, number | null> = existsSync(releasesFile) ? JSON.parse(readFileSync(releasesFile, 'utf8')) : {};
	const index: Record<string, number[]> = {};
	const todo = allPairs().slice(0, LIMIT);
	const only = process.env.TATOEBA_ONLY?.split(',');
	const queue = only ? todo.filter((p) => only.includes(p)) : todo;
	let done = 0;
	const worker = async () => {
		for (let pair = queue.shift(); pair; pair = queue.shift()) {
			const cached = `${CACHE}/${pair}.json`;
			let result: { v: number; directions: Directions; rows: number } | null = null;
			if (existsSync(cached)) {
				const c = JSON.parse(readFileSync(cached, 'utf8')) as { v: number; directions: Directions; rows: number };
				if (c.v === CACHE_VERSION) result = c;
			}
			if (!result) {
				const batch = await findBatch(pair, known);
				if (!batch) continue;
				const r = await readPair(pair, batch).catch((e) => {
					console.warn(`tatoeba-playlists: ${pair}: ${e instanceof Error ? e.message : e}`);
					return null;
				});
				if (!r) continue;
				result = { v: CACHE_VERSION, ...r };
				writeFileSync(cached, JSON.stringify(result));
			}
			for (const [key, file] of Object.entries(result.directions)) {
				const total = file.beginner.length + file.intermediate.length + file.advanced.length;
				if (total === 0) continue;
				writeFileSync(`${OUT}/${key}.json`, JSON.stringify(file));
				index[key] = [file.beginner.length, file.intermediate.length, file.advanced.length];
			}
			done++;
		}
	};
	await Promise.all(Array.from({ length: 6 }, worker));
	writeFileSync(releasesFile, JSON.stringify(known));
	writeFileSync(`${OUT}/index.json`, JSON.stringify(Object.fromEntries(Object.entries(index).sort())));
	console.log(`tatoeba-playlists: ${done} pairs, ${Object.keys(index).length} directions written to ${OUT}`);
}

main().catch((e) => {
	console.warn(`tatoeba-playlists: skipped (${e instanceof Error ? e.message : e})`);
	if (strict) process.exit(1);
	mkdirSync(OUT, { recursive: true });
	if (!existsSync(`${OUT}/index.json`)) writeFileSync(`${OUT}/index.json`, '{}');
});
