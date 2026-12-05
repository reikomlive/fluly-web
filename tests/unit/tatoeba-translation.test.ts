import { describe, expect, it } from 'vitest';
import { buildPlaylists } from '../../src/lib/domain/tatoeba-playlists';
import { toLessonView } from '../../src/lib/domain/lesson-view';
import { tatoebaTranslation } from '../../src/lib/domain/tatoeba-translation';
import { playlistCountWord } from '../../src/lib/domain/series';

const file = { beginner: [['Hello.', 'Hola.'], ['Thanks.', ''], ['Bye.', 'Adios.']] as [string, string][] };
const view = () => toLessonView(buildPlaylists(file, 'es', 'en')[0].episodes[0]);

describe('the Tatoeba translation of a sentence (ContentController nativeTranslations)', () => {
	it('the lesson view carries the translations and their language', () => {
		expect(view().nativeTranslations).toEqual({ lang: 'es', items: ['Hola.', '', 'Adios.'] });
	});
	it('the learner\'s native language picks it; an empty translation, another language or another index has none', () => {
		const src = view().nativeTranslations;
		expect(tatoebaTranslation(src, 'es', 0)).toBe('Hola.');
		expect(tatoebaTranslation(src, 'es', 2)).toBe('Adios.');
		expect(tatoebaTranslation(src, 'es', 1)).toBeNull();
		expect(tatoebaTranslation(src, 'es', 7)).toBeNull();
		expect(tatoebaTranslation(src, 'fr', 0)).toBeNull();
		expect(tatoebaTranslation(undefined, 'es', 0)).toBeNull();
	});
});

describe('the count line of a playlist', () => {
	const text = { mediaKind: 'none', type: 'text' } as const;
	const video = { mediaKind: 'video', type: 'video' } as const;
	it('Videos for a series with a video, Lessons for text (Tatoeba) and for a playlist', () => {
		expect(playlistCountWord('series', [text, text])).toBe('lessons');
		expect(playlistCountWord('series', [video, video])).toBe('videos');
		expect(playlistCountWord('playlist', [video])).toBe('lessons');
	});
});
