// The Tatoeba pair files of the Fluly releases (https://github.com/reikomlive/tatoeba-sentences/releases): which release holds a pair, and a pair file
// streamed row by row. Shared by scripts/build-tatoeba.ts (quiz pages) and scripts/build-tatoeba-playlists.ts (Home playlists).
import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { TATOEBA_CODES, parseTsvLine, type PairRow } from '../../src/lib/domain/tatoeba';

const BASE = 'https://github.com/reikomlive/tatoeba-sentences/releases/download/language-pairs-batch';
const RELEASES = 11;

/** Every pair file name of the languages of the app: the two Tatoeba codes, alphabetical. */
export function allPairs(): string[] {
	const codes = [...new Set(Object.values(TATOEBA_CODES))].sort();
	const pairs: string[] = [];
	for (let i = 0; i < codes.length; i++) for (let j = i + 1; j < codes.length; j++) pairs.push(`${codes[i]}_${codes[j]}`);
	return pairs;
}

export const urlOf = (batch: number, pair: string): string => `${BASE}-${String(batch).padStart(2, '0')}/${pair}.tsv.gz`;

export async function findBatch(pair: string, known: Record<string, number | null>): Promise<number | null> {
	if (pair in known) return known[pair];
	for (let b = 1; b <= RELEASES; b++) {
		const r = await fetch(urlOf(b, pair), { method: 'HEAD', redirect: 'follow' }).catch(() => null);
		if (r?.status === 200) return (known[pair] = b);
	}
	return (known[pair] = null);
}

/** The data rows of a pair file, in file order (the header is skipped). Stopping the loop closes the connection. */
export async function* streamRows(url: string): AsyncGenerator<PairRow> {
	const res = await fetch(url, { redirect: 'follow' });
	if (!res.ok || !res.body) throw new Error(`${res.status} ${url}`);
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
				if (p) yield [p.id1, p.text1, p.lang1, p.id2, p.text2, p.lang2];
			}
		}
	} finally {
		source.destroy();
		gunzip.destroy();
	}
}
