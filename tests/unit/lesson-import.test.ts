import { describe, expect, it } from 'vitest';
import { buildImportLessonDoc, firstLine, importLessonId, linkSource, splitIntoSentences, toSrt, youTubeId } from '../../src/lib/domain/lesson-import';
import { parseSubtitles } from '../../src/lib/domain/subtitles';

describe('lesson import', () => {
	it('reads YouTube ids from the usual link shapes', () => {
		expect(youTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
		expect(youTubeId('https://youtube.com/watch?feature=x&v=dQw4w9WgXcQ&t=3')).toBe('dQw4w9WgXcQ');
		expect(youTubeId('https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe('dQw4w9WgXcQ');
		expect(youTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
		expect(youTubeId('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
		expect(youTubeId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
	});
	it('sorts links like Flutter: YouTube, then any http(s) article, else nothing', () => {
		expect(linkSource(' https://youtu.be/dQw4w9WgXcQ ')).toBe('youtube');
		expect(linkSource('https://lemonde.fr/a')).toBe('article');
		expect(linkSource('lemonde.fr/a')).toBeNull();
		expect(linkSource('')).toBeNull();
	});
	it('takes the first non-empty line as the title and splits sentences like LessonService', () => {
		expect(firstLine('\n  \n  Bonjour tout le monde \nsuite')).toBe('Bonjour tout le monde');
		expect(splitIntoSentences('Un. Deux!  Trois?\nQuatre')).toEqual(['Un.', 'Deux!', 'Trois?', 'Quatre']); // \s includes the newline, in Dart too
	});
	it('writes captions as SRT that the subtitle parser reads back', () => {
		const lines = [
			{ text: 'Hola', start: 0, end: 1.5 },
			{ text: 'Adiós', start: 3661.25, end: 3662 }
		];
		const srt = toSrt(lines);
		expect(srt).toContain('01:01:01,250 --> 01:01:02,000');
		expect(parseSubtitles(srt)).toEqual(lines);
	});
	it('ids are microseconds since the epoch, as on Flutter web', () => {
		expect(importLessonId(1_700_000_000_000, 7)).toBe('1700000000000007');
	});
	it('builds the LessonModel.toMap document', () => {
		const doc = buildImportLessonDoc({ id: '1', userId: 'u1', title: 'T', language: 'fr', content: 'A. B.', transcript: [{ text: 'A.', start: 0, end: 1 }], type: 'video', videoUrl: 'https://youtu.be/dQw4w9WgXcQ', imageUrl: 'img', now: new Date('2026-12-03T10:00:00Z') });
		expect(doc).toMatchObject({ id: '1', userId: 'u1', sentences: ['A.', 'B.'], transcript: [{ text: 'A.', start: 0, end: 1 }], createdAt: '2026-12-03T10:00:00.000Z', type: 'video', difficulty: 'intermediate', originality: 'original', isPublic: false, isLocal: false, subtitleUrl: null });
		expect(Object.keys(doc)).toHaveLength(30);
	});
});
