import { describe, expect, it } from 'vitest';
import { lessonToMap, mapCatalogLesson, parseDurationSeconds, parseLesson, smartChunks } from '../../src/lib/domain/lesson';
import { parseTranscript, sentenceAt } from '../../src/lib/domain/transcript';
import { determineMediaKind, usableMediaUrl } from '../../src/lib/domain/media';
import { extractYouTubeVideoId, getYouTubeThumbnail } from '../../src/lib/domain/youtube';

describe('parseLesson defaults (LessonModel.fromMap)', () => {
	it('fills Flutter defaults for an empty map', () => {
		const l = parseLesson({}, 'abc');
		expect(l).toMatchObject({
			id: 'abc', userId: '', title: 'Untitled', language: 'en', content: '', type: 'text',
			difficulty: 'intermediate', genre: 'general', source: 'system', originality: 'original',
			sentences: [], transcript: [], tags: [], progress: 0, likes: 0, views: 0, commentCount: 0,
			isFavorite: false, isPublic: false, isPublished: false, isLocal: false,
			imageUrl: null, videoUrl: null, seriesIndex: null, createdAt: null, createdAtKind: 'missing'
		});
	});
	it('uses map id when docId is empty', () => {
		expect(parseLesson({ id: 'x' }, '').id).toBe('x');
	});
	it('numbers that arrive as strings; non-integers fall back to 0 (int.tryParse)', () => {
		const l = parseLesson({ progress: '42', likes: '7', views: 3, commentCount: '1.5', seriesIndex: '2' }, 'a');
		expect([l.progress, l.likes, l.views, l.commentCount, l.seriesIndex]).toEqual([42, 7, 3, 0, 2]);
	});
	it('booleans are true only when exactly true', () => {
		const l = parseLesson({ isPublic: 'true', isFavorite: 1, isPublished: true }, 'a');
		expect([l.isPublic, l.isFavorite, l.isPublished]).toEqual([false, false, true]);
	});
	it('createdAt kinds: Timestamp, string, missing', () => {
		expect(parseLesson({ createdAt: { seconds: 1700000000, nanoseconds: 0 } }, 'a')).toMatchObject({
			createdAt: '2023-11-14T22:13:20.000Z', createdAtKind: 'timestamp'
		});
		expect(parseLesson({ createdAt: '2024-01-25T03:47:26.000Z' }, 'a')).toMatchObject({
			createdAt: '2024-01-25T03:47:26.000Z', createdAtKind: 'string'
		});
		expect(parseLesson({ createdAt: 'not a date' }, 'a')).toMatchObject({ createdAt: null, createdAtKind: 'string' });
	});
	it('moves legacy top-level duration into metadata.durationSeconds', () => {
		expect(parseLesson({ duration: '553' }, 'a').metadata.durationSeconds).toBe(553);
		expect(parseLesson({ durationSeconds: 61.6 }, 'a').metadata.durationSeconds).toBe(62);
		expect(parseLesson({ duration: '1:02:03' }, 'a').metadata.durationSeconds).toBe(3723);
		expect(parseLesson({ duration: 'abc' }, 'a').metadata).toEqual({});
		expect(parseLesson({ duration: 90, metadata: { durationSeconds: 5 } }, 'a').metadata.durationSeconds).toBe(5);
	});
	it('parseDurationSeconds edge cases', () => {
		expect(parseDurationSeconds('')).toBe(0);
		expect(parseDurationSeconds('2:30')).toBe(150);
		expect(parseDurationSeconds('x:30')).toBe(0);
		expect(parseDurationSeconds(null)).toBe(0);
	});
	it('drops transcript lines without numeric start/end instead of throwing', () => {
		const t = parseTranscript([{ text: 'a', start: 0, end: 1 }, { text: 'b' }, { text: 'c', start: '1', end: 2 }, null]);
		expect(t).toEqual([{ text: 'a', start: 0, end: 1 }]);
	});
});

describe('mapCatalogLesson (_mapJsonToLesson)', () => {
	it('maps audioUrl to videoUrl and defaults userId/language from the catalog', () => {
		const l = mapCatalogLesson({ id: 'pod_1', title: 'T', audioUrl: 'https://x/a.mp3', type: 'audio' }, 'de', 'system_podcast')!;
		expect(l.videoUrl).toBe('https://x/a.mp3');
		expect(l.userId).toBe('system_podcast');
		expect(l.language).toBe('de');
	});
	it('videoUrl wins over audioUrl; empty string videoUrl becomes null (no fallback), as in Dart', () => {
		expect(mapCatalogLesson({ id: 'a', videoUrl: 'v', audioUrl: 'a' }, 'en', 'u')!.videoUrl).toBe('v');
		expect(mapCatalogLesson({ id: 'a', videoUrl: '', audioUrl: 'a' }, 'en', 'u')!.videoUrl).toBeNull();
	});
	it('fills the YouTube thumbnail from the media url when imageUrl is blank, and normalises ytimg urls', () => {
		const a = mapCatalogLesson({ id: 'yt_x', videoUrl: 'https://www.youtube.com/watch?v=XEkE4BZyu4Y', imageUrl: '' }, 'de', 's')!;
		expect(a.imageUrl).toBe('https://i.ytimg.com/vi/XEkE4BZyu4Y/mqdefault.jpg');
		const b = mapCatalogLesson({ id: 'yt_x', imageUrl: 'https://i.ytimg.com/vi_webp/XEkE4BZyu4Y/maxresdefault.webp' }, 'de', 's')!;
		expect(b.imageUrl).toBe('https://i.ytimg.com/vi/XEkE4BZyu4Y/mqdefault.jpg');
		const c = mapCatalogLesson({ id: 'story', imageUrl: 'assets/images/book_cover_placeholder.png' }, 'en', 's')!;
		expect(c.imageUrl).toBe('assets/images/book_cover_placeholder.png');
	});
	it('returns null for items without an id', () => {
		expect(mapCatalogLesson({ title: 'x' }, 'en', 's')).toBeNull();
	});
});

describe('smartChunks (_generateSmartChunks)', () => {
	it('prefers transcript text, then sentences, then split content', () => {
		const base = { transcript: [], sentences: [], content: '', language: 'en' };
		expect(smartChunks({ ...base, transcript: [{ text: ' a ', start: 0, end: 1 }] })).toEqual([' a ']);
		expect(smartChunks({ ...base, sentences: [' one ', '  ', 'two'] })).toEqual(['one', 'two']);
		expect(smartChunks({ ...base, content: 'One. Two! Three?' })).toEqual(['One.', 'Two!', 'Three?']);
	});
});

describe('sentenceAt (_checkSync)', () => {
	const lines = [
		{ text: 'a', start: 0, end: 2 }, { text: 'b', start: 2, end: 4 }, { text: 'c', start: 6, end: 8 }
	];
	it('finds the containing line, the gap predecessor, and clamps', () => {
		expect(sentenceAt(lines, 0)).toBe(0);
		expect(sentenceAt(lines, 3.9)).toBe(1);
		expect(sentenceAt(lines, 5)).toBe(1); // gap: the line before the next start
		expect(sentenceAt(lines, 99)).toBe(2);
		expect(sentenceAt([], 1)).toBe(-1);
	});
});

describe('media kind (_determineMediaType)', () => {
	it('reading types win over stale media', () => {
		expect(determineMediaKind({ id: 'x', type: 'story', videoUrl: 'https://a/b.mp3' })).toBe('none');
	});
	it('detects audio, video and YouTube audio', () => {
		expect(determineMediaKind({ id: 'pod', type: 'audio', videoUrl: 'https://a/b' })).toBe('audio');
		expect(determineMediaKind({ id: 'x', type: 'news', videoUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' })).toBe('video');
		expect(determineMediaKind({ id: 'yt_audio_aaaaaaaaaaa', type: 'audio', videoUrl: 'https://youtu.be/aaaaaaaaaaa' })).toBe('youtube-audio');
		expect(determineMediaKind({ id: 'x', type: 'misc', videoUrl: 'https://a/b.OGG?x=1' })).toBe('audio');
		expect(determineMediaKind({ id: 'x', type: 'misc', videoUrl: 'https://a/b.mp4' })).toBe('video');
	});
	it('ignores sentinel urls', () => {
		for (const v of ['null', 'None', 'undefined', '  ', null]) expect(usableMediaUrl({ videoUrl: v })).toBeNull();
	});
});

describe('youtube id', () => {
	it('extracts from the common URL shapes', () => {
		const id = 'XEkE4BZyu4Y';
		for (const u of [
			`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}`, `https://www.youtube.com/embed/${id}`,
			`https://www.youtube.com/shorts/${id}`, `youtube.com/watch?v=${id}`, `https://i.ytimg.com/vi/${id}/hq.jpg`
		]) expect(extractYouTubeVideoId(u)).toBe(id);
		expect(extractYouTubeVideoId('https://example.com/watch?v=XEkE4BZyu4Y')).toBeNull();
		expect(getYouTubeThumbnail('nope')).toBeNull();
	});
});

describe('lessonToMap (LessonModel.toMap)', () => {
	const podcast = mapCatalogLesson({
		id: 'pod_1', title: 'Episode', content: 'Hola. Adios.', sentences: ['Hola.', 'Adios.'], audioUrl: 'https://a/b.mp3', type: 'audio', difficulty: 'A2', genre: 'news',
		source: 'system', originality: 'adapted', isPublished: true, seriesId: 's1', seriesTitle: 'Serie', seriesIndex: 3, tags: ['x'],
		transcript: [{ text: 'Hola.', start: 0, end: 1.5 }, { text: 'Adios.', start: 1.5, end: 3 }],
		metadata: { contentType: 'podcast_episode', durationSeconds: 3, feedUrl: 'https://f', practiceChecks: [{ q: 1 }] }
	}, 'es', 'system_podcast')!;

	it('writes the 29 fields of Flutter in its order, keeping series, source, originality, publication, metadata and the original text', () => {
		const m = lessonToMap(podcast);
		expect(Object.keys(m)).toEqual([
			'id', 'userId', 'title', 'language', 'content', 'sentences', 'transcript', 'createdAt', 'progress', 'imageUrl', 'isFavorite', 'type', 'originality',
			'difficulty', 'genre', 'source', 'originalAuthorId', 'isPublic', 'isPublished', 'tags', 'likes', 'views', 'commentCount', 'metadata', 'seriesId',
			'seriesTitle', 'seriesIndex', 'videoUrl', 'subtitleUrl', 'isLocal'
		]);
		expect(m).toMatchObject({
			userId: 'system_podcast', content: 'Hola. Adios.', originality: 'adapted', source: 'system', isPublished: true, seriesId: 's1', seriesTitle: 'Serie', seriesIndex: 3,
			videoUrl: 'https://a/b.mp3', metadata: { contentType: 'podcast_episode', durationSeconds: 3, feedUrl: 'https://f', practiceChecks: [{ q: 1 }] }
		});
		expect(m.transcript).toEqual([{ text: 'Hola.', start: 0, end: 1.5 }, { text: 'Adios.', start: 1.5, end: 3 }]);
	});
	it('parses back to the same lesson', () => {
		// (a lesson without a creation date is written with now, as Flutter's fromMap does when it reads one)
		const { createdAt, createdAtKind, ...rest } = parseLesson(JSON.parse(JSON.stringify(lessonToMap(podcast))), 'pod_1');
		const { createdAt: _c, createdAtKind: _k, ...expected } = podcast;
		expect(rest).toEqual(expected);
		expect(createdAt).toBeTruthy();
		expect(createdAtKind).toBe('string');
	});
});
