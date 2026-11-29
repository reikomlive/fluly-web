// Tatoeba virtual quiz units (`tatoeba_N` quiz levels): TatoebaService.getPairFileName / toTatoebaCode / loadSentencePairsPaginated and
// QuizDataFetcher. On the web the pair files are cut into static JSON pages at build time (scripts/build-tatoeba.ts), because GitHub release
// downloads send no CORS headers and are far too big for a browser.

/** App language code to Tatoeba's three letter code (TatoebaService.codeMapping for the languages of this app; the last six are not in Flutter's map). */
export const TATOEBA_CODES: Record<string, string> = { en: 'eng', es: 'spa', fr: 'fra', de: 'deu', zh: 'cmn', ja: 'jpn', ar: 'arb', pt: 'por', it: 'ita', ru: 'rus', ko: 'kor', hi: 'hin', sw: 'swh', nl: 'nld', id: 'ind', bn: 'ben', ms: 'zsm', pl: 'pol', tl: 'tgl', tr: 'tur', uk: 'ukr', vi: 'vie' };
export const toTatoebaCode = (app: string): string => TATOEBA_CODES[app.toLowerCase().split('-')[0]] ?? app.toLowerCase();

/** The pair file name: the two codes, alphabetical. */
export function pairName(native: string, target: string): string {
	return [toTatoebaCode(native), toTatoebaCode(target)].sort().join('_');
}

export const UNIT_SIZE = 20; // lines per unit (pageSize: 20 in QuizDataFetcher)
export const UNITS_PER_PAGE = 10; // units per static page file
export const MAX_UNITS = 40; // units kept per pair (the data budget)

export interface SentencePair {
	id1: string;
	text1: string;
	lang1: string;
	id2: string;
	text2: string;
	lang2: string;
}
/** SentencePair.fromTsv: six tab separated columns, otherwise the line is skipped. */
export function parseTsvLine(line: string): SentencePair | null {
	const p = line.split('\t');
	return p.length < 6 ? null : { id1: p[0], text1: p[1], lang1: p[2], id2: p[3], text2: p[4], lang2: p[5] };
}

/** Compact page rows, as written to static/tatoeba/<pair>/p<k>.json: one array of [id1, text1, lang1, id2, text2, lang2] per line. */
export type PairRow = [string, string, string, string, string, string];
export const pageFile = (unit: number): string => `p${Math.floor((unit - 1) / UNITS_PER_PAGE)}.json`;
export const pageUrl = (native: string, target: string, unit: number): string => `/tatoeba/${pairName(native, target)}/${pageFile(unit)}`;

/** `tatoeba_N` to N (at least 1), or null for any other level id. */
export function unitOf(levelId: string): number | null {
	const m = /^tatoeba_(\d+)$/.exec(levelId);
	return m ? Math.max(1, Number(m[1])) : null;
}

/**
 * The questions of unit N from its page of rows. QuizDataFetcher takes `text2` as the sentence to learn and `text1` as the native one, which is only right
 * when the pair file lists the target second. The row's language codes say which is which, so the right one is used whatever the file order.
 */
export function unitQuestions(rows: PairRow[], unit: number, native: string, target: string): Array<Record<string, unknown>> {
	const start = ((unit - 1) % UNITS_PER_PAGE) * UNIT_SIZE;
	const targetCode = toTatoebaCode(target);
	return rows.slice(start, start + UNIT_SIZE).map(([id1, t1, l1, id2, t2]) => {
		const targetFirst = l1 === targetCode;
		const targetId = targetFirst ? id1 : id2;
		return { id: targetId, type: 'target_to_native', targetSentence: targetFirst ? t1 : t2, nativeSentence: targetFirst ? t2 : t1, audioUrl: `https://audio.tatoeba.org/sentences/${targetCode}/${targetId}.mp3` };
	});
}
