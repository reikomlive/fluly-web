// Cuts the Tatoeba sentence pairs of the Fluly releases into static JSON pages for the `tatoeba_N` quiz units (see src/lib/domain/tatoeba.ts).
//   npm run tatoeba          (also part of `prebuild`; offline or failing downloads only warn, unless STRICT_TATOEBA=1)
// Source: https://github.com/reikomlive/tatoeba-sentences/releases (language-pairs-batch-01..11, one <pair>.tsv.gz per pair). Only the first
// MAX_UNITS * 20 lines of each file are read (the download is stopped there), so a build fetches about 100 KB per pair, not the 20 MB file.
// Output: static/tatoeba/<pair>/p<k>.json (10 units each) and static/tatoeba/index.json (pairs and their unit counts). Cache: .cache/tatoeba.
import { createGunzip } from 'node:zlib';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { Readable } from 'node:stream';
import { MAX_UNITS, TATOEBA_CODES, UNITS_PER_PAGE, UNIT_SIZE, parseTsvLine, type PairRow } from '../src/lib/domain/tatoeba';

const BASE = 'https://github.com/reikomlive/tatoeba-sentences/releases/download/language-pairs-batch';
const RELEASES = 11;
const OUT = 'static/tatoeba';
const CACHE = '.cache/tatoeba';
const strict = process.env.STRICT_TATOEBA === '1';
const LIMIT = Number(process.env.TATOEBA_PAIRS ?? 0) || Infinity; // for quick local runs

const codes = [...new Set(Object.values(TATOEBA_CODES))].sort();
const pairs: string[] = [];
for (let i = 0; i < codes.length; i++) for (let j = i + 1; j < codes.length; j++) pairs.push(`${codes[i]}_${codes[j]}`);

const urlOf = (batch: number, pair: string) => `${BASE}-${String(batch).padStart(2, '0')}/${pair}.tsv.gz`;

async function findBatch(pair: string, known: Record<string, number | null>): Promise<number | null> {
	if (pair in known) return known[pair];
	for (let b = 1; b <= RELEASES; b++) {
		const r = await fetch(urlOf(b, pair), { method: 'HEAD', redirect: 'follow' }).catch(() => null);
		if (r?.status === 200) return (known[pair] = b);
	}
	return (known[pair] = null);
}

/** The first `lines` data lines of a pair file; the connection is closed as soon as they are in. */
async function firstLines(url: string, lines: number): Promise<PairRow[]> {
	const res = await fetch(url, { redirect: 'follow' });
	if (!res.ok || !res.body) throw new Error(`${res.status} ${url}`);
	const rows: PairRow[] = [];
	let rest = '';
	let header = true;
	const gunzip = createGunzip();
	const source = Readable.fromWeb(res.body as never);
	source.pipe(gunzip);
	try {
		for await (const chunk of gunzip) {
			rest += (chunk as Buffer).toString('utf8');
			const parts = rest.split('\n');
			rest = parts.pop() ?? '';
			for (const line of parts) {
				if (header) {
					header = false;
					continue;
				}
				const p = parseTsvLine(line.replace(/\r$/, ''));
				if (p) rows.push([p.id1, p.text1, p.lang1, p.id2, p.text2, p.lang2]);
				if (rows.length >= lines) return rows;
			}
		}
	} finally {
		source.destroy();
		gunzip.destroy();
	}
	return rows;
}

async function main(): Promise<void> {
	mkdirSync(CACHE, { recursive: true });
	const releasesFile = `${CACHE}/releases.json`;
	const known: Record<string, number | null> = existsSync(releasesFile) ? JSON.parse(readFileSync(releasesFile, 'utf8')) : {};
	const index: Record<string, number> = {};
	let done = 0;
	const only = process.env.TATOEBA_ONLY?.split(',');
	const todo = (only ?? pairs).slice(0, LIMIT);
	const worker = async () => {
		for (let pair = todo.shift(); pair; pair = todo.shift()) {
			const cached = `${CACHE}/${pair}.json`;
			let rows: PairRow[] | null = existsSync(cached) ? (JSON.parse(readFileSync(cached, 'utf8')) as PairRow[]) : null;
			if (!rows) {
				const batch = await findBatch(pair, known);
				if (!batch) continue;
				rows = await firstLines(urlOf(batch, pair), MAX_UNITS * UNIT_SIZE).catch((e) => {
					console.warn(`tatoeba: ${pair}: ${e instanceof Error ? e.message : e}`);
					return null;
				});
				if (!rows || rows.length === 0) continue;
				writeFileSync(cached, JSON.stringify(rows));
			}
			rmSync(`${OUT}/${pair}`, { recursive: true, force: true });
			mkdirSync(`${OUT}/${pair}`, { recursive: true });
			const perPage = UNITS_PER_PAGE * UNIT_SIZE;
			for (let k = 0; k * perPage < rows.length; k++) writeFileSync(`${OUT}/${pair}/p${k}.json`, JSON.stringify(rows.slice(k * perPage, (k + 1) * perPage)));
			index[pair] = Math.ceil(rows.length / UNIT_SIZE);
			done++;
		}
	};
	await Promise.all(Array.from({ length: 8 }, worker));
	writeFileSync(releasesFile, JSON.stringify(known));
	mkdirSync(OUT, { recursive: true });
	writeFileSync(`${OUT}/index.json`, JSON.stringify(Object.fromEntries(Object.entries(index).sort())));
	console.log(`tatoeba: ${done} pairs written to ${OUT}`);
}

main().catch((e) => {
	console.warn(`tatoeba: skipped (${e instanceof Error ? e.message : e})`);
	if (strict) process.exit(1);
	mkdirSync(OUT, { recursive: true });
	if (!existsSync(`${OUT}/index.json`)) writeFileSync(`${OUT}/index.json`, '{}');
});
