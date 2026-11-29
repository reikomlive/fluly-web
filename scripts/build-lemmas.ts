// Builds the static lemma dictionaries the word card uses for `baseForm` (src/lib/domain/lemma.ts).
//   npm run lemmas        (also part of `prebuild`; offline or failing downloads only warn, unless STRICT_LEMMAS=1)
// Source: the same GitHub release Flutter's DictionaryManager downloads at run time (`reikomlive/linguaflow-dictionaries`, one
// lemmatization-<code>.txt.gz per language). Output: static/lemmas/<code>.txt (grouped by lemma) and static/lemmas/index.json. Cache: .cache/lemmas.
import { gunzipSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { LEMMA_LANGUAGES, groupByLemma, parseDictionary } from '../src/lib/domain/lemma';

const BASE = 'https://github.com/reikomlive/linguaflow-dictionaries/releases/latest/download';
const OUT = 'static/lemmas';
const CACHE = '.cache/lemmas';
const strict = process.env.STRICT_LEMMAS === '1';

async function fetchGz(code: string): Promise<Buffer> {
	const cached = `${CACHE}/${code}.txt.gz`;
	if (existsSync(cached)) return readFileSync(cached);
	const res = await fetch(`${BASE}/lemmatization-${code}.txt.gz`, { redirect: 'follow' });
	if (!res.ok) throw new Error(`${res.status} ${code}`);
	const bytes = Buffer.from(await res.arrayBuffer());
	if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error(`not gzip: ${code}`);
	writeFileSync(cached, bytes);
	return bytes;
}

async function main(): Promise<void> {
	mkdirSync(CACHE, { recursive: true });
	mkdirSync(OUT, { recursive: true });
	const index: Record<string, number> = {};
	const todo = [...LEMMA_LANGUAGES];
	const worker = async () => {
		for (let code = todo.shift(); code; code = todo.shift()) {
			try {
				// Decoded as UTF-8 (Flutter's String.fromCharCodes on the raw bytes garbles non-ASCII text, see ARCHITECTURE.md); a BOM is not text.
				const text = gunzipSync(await fetchGz(code)).toString('utf8').replace(/^﻿/, '');
				const map = parseDictionary(text);
				writeFileSync(`${OUT}/${code}.txt`, groupByLemma(map));
				index[code] = map.size;
			} catch (e) {
				console.warn(`lemmas: ${code}: ${e instanceof Error ? e.message : e}`);
				if (strict) process.exit(1);
			}
		}
	};
	await Promise.all(Array.from({ length: 6 }, worker));
	writeFileSync(`${OUT}/index.json`, JSON.stringify(Object.fromEntries(Object.entries(index).sort())));
	console.log(`lemmas: ${Object.keys(index).length} languages written to ${OUT}`);
}

main().catch((e) => {
	console.warn(`lemmas: skipped (${e instanceof Error ? e.message : e})`);
	if (strict) process.exit(1);
});
