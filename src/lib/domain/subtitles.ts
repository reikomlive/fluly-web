// Port of packages/shared_ui/lib/utils/subtitle_parser.dart (SRT and WebVTT) and of the web fetch in
// reader_screen_web.dart:_fetchWebSubtitles. Pure: the fetch takes its fetch function and timer as arguments.
import type { TranscriptLine } from './transcript';

const TIMESTAMP = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{3})/;
const ARROW = /\s*-->\s*/;

/** Dart's int.tryParse != null: a whole-string integer (optional sign, decimal or 0x hex). */
function isInteger(s: string): boolean {
	return /^[+-]?\d+$/.test(s) || /^[+-]?0x[0-9a-f]+$/i.test(s);
}

function seconds(m: RegExpExecArray): number {
	const h = m[1] !== undefined ? parseInt(m[1], 10) : 0;
	return h * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) + parseInt(m[4], 10) / 1000;
}

/** HTML-style tags (<i>, <c.color>, <00:01.000>) and {\an8} style overrides are removed. */
function cleanText(text: string): string {
	return text.replace(/<[^>]*>/g, '').replace(/\{[^}]*\}/g, '').trim();
}

/**
 * Cues in file order become lines sorted by start. A cue's lines are joined with one space (a blank line ends the cue, so does a bare
 * cue number that is followed by a timing line). A line that overlaps the next one is cut to end 0.05 s before it starts.
 */
export function parseSubtitles(content: string): TranscriptLine[] {
	const lines: TranscriptLine[] = [];
	const rows = content.split(/\r\n|\n|\r/);
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i].trim();
		if (!row.includes('-->')) continue;
		const parts = row.split(ARROW);
		if (parts.length !== 2) continue;
		const a = TIMESTAMP.exec(parts[0]);
		const b = TIMESTAMP.exec(parts[1]);
		if (!a || !b) continue;
		const start = seconds(a);
		const end = seconds(b);
		let text = '';
		let j = i + 1;
		while (j < rows.length) {
			const next = rows[j].trim();
			if (next === '') break;
			if (isInteger(next) && j + 1 < rows.length && rows[j + 1].includes('-->')) break;
			if (text !== '') text += ' ';
			text += next;
			j++;
		}
		const clean = cleanText(text);
		if (clean !== '') lines.push({ text: clean, start, end });
		i = j - 1;
	}
	lines.sort((x, y) => x.start - y.start);
	for (let i = 0; i < lines.length - 1; i++) {
		if (lines[i].end > lines[i + 1].start) lines[i] = { ...lines[i], end: lines[i + 1].start - 0.05 };
	}
	return lines;
}

export interface SubtitleFetchOptions {
	fetch?: typeof fetch;
	/** Base for a relative URL (the page's address). */
	base?: string;
	timeoutMs?: number;
	attempts?: number;
	now?: () => number;
}

/**
 * `_fetchWebSubtitles`: http, https or blob only; two attempts, each with a 12 s timeout; the second adds `_fluly_retry=<ms>` (not for a URL that
 * already has a query, nor a blob). A simple GET with no custom headers, so no CORS preflight. Throws the last error when nothing parsed.
 */
export async function fetchSubtitles(rawUrl: string, o: SubtitleFetchOptions = {}): Promise<TranscriptLine[]> {
	const doFetch = o.fetch ?? fetch;
	const uri = new URL(rawUrl.trim(), o.base ?? (typeof location !== 'undefined' ? location.href : 'http://localhost/'));
	if (uri.protocol !== 'http:' && uri.protocol !== 'https:' && uri.protocol !== 'blob:') throw new Error('Unsupported subtitle URL');
	const attempts = o.attempts ?? 2;
	const timeoutMs = o.timeoutMs ?? 12_000;
	let last: unknown = null;
	for (let attempt = 0; attempt < attempts; attempt++) {
		let target = uri.toString();
		if (attempt === 1 && uri.search === '' && uri.protocol !== 'blob:') {
			const retry = new URL(uri);
			retry.searchParams.set('_fluly_retry', String((o.now ?? Date.now)()));
			target = retry.toString();
		}
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), timeoutMs);
		try {
			const res = await doFetch(target, { signal: controller.signal });
			if (res.ok) {
				const parsed = parseSubtitles(await res.text());
				if (parsed.length > 0) return parsed;
				last = new Error('Subtitle response was empty');
			} else last = new Error(`Subtitle request returned ${res.status}`);
		} catch (e) {
			last = e;
		} finally {
			clearTimeout(timer);
		}
	}
	throw last ?? new Error('Unable to load subtitles');
}
