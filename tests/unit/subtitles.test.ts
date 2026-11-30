import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSubtitles, parseSubtitles } from '../../src/lib/domain/subtitles';

describe('parseSubtitles: SRT', () => {
	it('reads numbered cues with comma milliseconds', () => {
		const srt = '1\n00:00:01,000 --> 00:00:03,500\nHello world.\n\n2\n00:00:04,000 --> 00:00:06,000\nSecond cue.\n';
		expect(parseSubtitles(srt)).toEqual([
			{ text: 'Hello world.', start: 1, end: 3.5 },
			{ text: 'Second cue.', start: 4, end: 6 }
		]);
	});

	it('handles CRLF, a byte order mark and hours', () => {
		const srt = '﻿1\r\n01:02:03,004 --> 01:02:05,000\r\nLong one\r\n';
		expect(parseSubtitles(srt)).toEqual([{ text: 'Long one', start: 3723.004, end: 3725 }]);
	});

	it('joins the lines of a cue with one space', () => {
		expect(parseSubtitles('1\n00:00:01,000 --> 00:00:02,000\nFirst line\nsecond line\n')).toEqual([{ text: 'First line second line', start: 1, end: 2 }]);
	});

	it('a bare cue number before a timing line ends the cue even without a blank line', () => {
		const srt = '1\n00:00:01,000 --> 00:00:02,000\nOne\n2\n00:00:02,000 --> 00:00:03,000\nTwo\n';
		expect(parseSubtitles(srt).map((l) => l.text)).toEqual(['One', 'Two']);
	});

	it('a number that is part of the text (not before a timing line) stays', () => {
		expect(parseSubtitles('1\n00:00:01,000 --> 00:00:02,000\nYear\n1999\n')).toEqual([{ text: 'Year 1999', start: 1, end: 2 }]);
	});

	it('removes tags and style overrides, and drops cues that end up empty', () => {
		const srt = '1\n00:00:01,000 --> 00:00:02,000\n<i>Italic</i> {\\an8}text\n\n2\n00:00:03,000 --> 00:00:04,000\n<b></b>{\\an8}\n';
		expect(parseSubtitles(srt)).toEqual([{ text: 'Italic text', start: 1, end: 2 }]);
	});
});

describe('parseSubtitles: WebVTT', () => {
	it('skips the header, notes and cue ids; accepts mm:ss.mmm and cue settings', () => {
		const vtt = 'WEBVTT\nKind: captions\n\nNOTE a comment\n\nintro\n00:01.000 --> 00:02.500 align:start position:0%\n<c.yellow>Hello</c> there\n\n00:03.000 --> 00:04.000\nBye\n';
		expect(parseSubtitles(vtt)).toEqual([
			{ text: 'Hello there', start: 1, end: 2.5 },
			{ text: 'Bye', start: 3, end: 4 }
		]);
	});

	it('hour form with a dot', () => {
		expect(parseSubtitles('WEBVTT\n\n00:00:01.250 --> 00:00:02.000\nx\n')).toEqual([{ text: 'x', start: 1.25, end: 2 }]);
	});
});

describe('parseSubtitles: ordering and overlap', () => {
	it('sorts by start time', () => {
		const srt = '1\n00:00:05,000 --> 00:00:06,000\nlate\n\n2\n00:00:01,000 --> 00:00:02,000\nearly\n';
		expect(parseSubtitles(srt).map((l) => l.text)).toEqual(['early', 'late']);
	});

	it('a line that overlaps the next ends 0.05 s before the next starts', () => {
		const srt = '1\n00:00:01,000 --> 00:00:05,000\nlong\n\n2\n00:00:03,000 --> 00:00:04,000\nshort\n';
		const out = parseSubtitles(srt);
		expect(out[0].end).toBeCloseTo(2.95, 5);
		expect(out[1]).toEqual({ text: 'short', start: 3, end: 4 });
	});

	it('ignores timing lines it cannot read and lines with two arrows', () => {
		expect(parseSubtitles('00:00:01,000 --> nonsense\ntext\n\n00:00:01,000 --> 00:00:02,000 --> 00:00:03,000\ntext\n')).toEqual([]);
		expect(parseSubtitles('')).toEqual([]);
		expect(parseSubtitles('just words')).toEqual([]);
	});
});

describe('fetchSubtitles', () => {
	afterEach(() => vi.useRealTimers());
	const SRT = '1\n00:00:01,000 --> 00:00:02,000\nHi\n';
	const ok = (body: string) => new Response(body, { status: 200 });

	it('resolves a relative URL against the page and parses the body', async () => {
		const f = vi.fn().mockResolvedValue(ok(SRT));
		const lines = await fetchSubtitles('subs/a.srt', { fetch: f, base: 'https://fluly.io/lesson/x' });
		expect(f.mock.calls[0][0]).toBe('https://fluly.io/lesson/subs/a.srt');
		expect(lines).toEqual([{ text: 'Hi', start: 1, end: 2 }]);
	});

	it('refuses other schemes', async () => {
		await expect(fetchSubtitles('javascript:alert(1)', { fetch: vi.fn() })).rejects.toThrow('Unsupported');
		await expect(fetchSubtitles('file:///etc/passwd', { fetch: vi.fn() })).rejects.toThrow('Unsupported');
	});

	it('tries twice: the second try adds _fluly_retry unless the URL already has a query', async () => {
		const f = vi.fn().mockResolvedValueOnce(new Response('', { status: 500 })).mockResolvedValueOnce(ok(SRT));
		const lines = await fetchSubtitles('https://cdn.example/a.vtt', { fetch: f, now: () => 123 });
		expect(f).toHaveBeenCalledTimes(2);
		expect(f.mock.calls[0][0]).toBe('https://cdn.example/a.vtt');
		expect(f.mock.calls[1][0]).toBe('https://cdn.example/a.vtt?_fluly_retry=123');
		expect(lines).toHaveLength(1);
		const g = vi.fn().mockRejectedValueOnce(new Error('net')).mockResolvedValueOnce(ok(SRT));
		await fetchSubtitles('https://cdn.example/a.vtt?sig=abc', { fetch: g });
		expect(g.mock.calls[1][0]).toBe('https://cdn.example/a.vtt?sig=abc');
	});

	it('an empty or unreadable body counts as a failure, and the last error is thrown after two tries', async () => {
		const f = vi.fn().mockImplementation(() => Promise.resolve(ok('nothing here')));
		await expect(fetchSubtitles('https://cdn.example/a.srt', { fetch: f })).rejects.toThrow('empty');
		expect(f).toHaveBeenCalledTimes(2);
		const h = vi.fn().mockResolvedValue(new Response('', { status: 404 }));
		await expect(fetchSubtitles('https://cdn.example/a.srt', { fetch: h })).rejects.toThrow('404');
	});

	it('aborts a request after the timeout', async () => {
		vi.useFakeTimers();
		const f = vi.fn().mockImplementation((_u: string, init: RequestInit) => new Promise((_res, rej) => init.signal!.addEventListener('abort', () => rej(new Error('aborted')))));
		const p = fetchSubtitles('https://slow.example/a.srt', { fetch: f, timeoutMs: 12_000 });
		const assertion = expect(p).rejects.toThrow('aborted');
		await vi.advanceTimersByTimeAsync(12_000);
		await vi.advanceTimersByTimeAsync(12_000);
		await assertion;
		expect(f).toHaveBeenCalledTimes(2);
	});

	it('blob URLs are allowed and never get the retry parameter', async () => {
		const f = vi.fn().mockResolvedValueOnce(new Response('', { status: 500 })).mockResolvedValueOnce(ok(SRT));
		await fetchSubtitles('blob:https://fluly.io/1234-abcd', { fetch: f });
		expect(f.mock.calls[1][0]).toBe('blob:https://fluly.io/1234-abcd');
	});
});
