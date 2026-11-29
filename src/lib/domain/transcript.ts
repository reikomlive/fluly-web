// Port of packages/shared_models/lib/src/lesson/transcript_line.dart.
// Deviation: lines without numeric start/end are dropped (Flutter throws).

export interface TranscriptLine {
	text: string;
	start: number;
	end: number;
}

export function parseTranscriptLine(raw: unknown): TranscriptLine | null {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
	const m = raw as Record<string, unknown>;
	if (typeof m.start !== 'number' || typeof m.end !== 'number') return null;
	if (!Number.isFinite(m.start) || !Number.isFinite(m.end)) return null;
	const text = m.text;
	return {
		text: text === undefined || text === null ? '' : typeof text === 'string' ? text : String(text),
		start: m.start,
		end: m.end
	};
}

export function parseTranscript(raw: unknown): TranscriptLine[] {
	if (!Array.isArray(raw)) return [];
	const out: TranscriptLine[] = [];
	for (const item of raw) {
		const line = parseTranscriptLine(item);
		if (line) out.push(line);
	}
	return out;
}

/**
 * Index of the active line at `t`, mirroring `_checkSync` in reader_screen_web.dart:
 * keep the current line while inside it, else the first line containing t,
 * else the line before the next start, else the last line. -1 when empty.
 */
export function sentenceAt(lines: readonly TranscriptLine[], t: number, current = -1): number {
	if (lines.length === 0) return -1;
	if (current >= 0 && current < lines.length && t >= lines[current].start && t < lines[current].end) {
		return current;
	}
	// Binary search for the last line with start <= t (lines are ordered by start).
	let lo = 0;
	let hi = lines.length - 1;
	let candidate = -1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (lines[mid].start <= t) {
			candidate = mid;
			lo = mid + 1;
		} else {
			hi = mid - 1;
		}
	}
	if (candidate >= 0 && t < lines[candidate].end) return candidate;
	// Linear fallback for unordered/overlapping data, identical to Flutter's scan.
	for (let i = 0; i < lines.length; i++) {
		if (t >= lines[i].start && t < lines[i].end) return i;
	}
	for (let i = 0; i < lines.length; i++) {
		if (lines[i].start > t) return i > 0 ? i - 1 : 0;
	}
	return lines.length - 1;
}
