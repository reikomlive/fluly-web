import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS, GENRE_CATEGORIES, filterLessons, isFiltering } from '../../src/lib/domain/home-filters';
import type { LessonCard } from '../../src/lib/domain/card';

const c = (id: string, o: Partial<LessonCard> = {}): LessonCard => ({ id, title: id, language: 'fr', type: 'text', owner: 'x', imageUrl: null, difficulty: 'beginner', genre: 'general', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none', ...o });
const L = [
	c('t1', { createdAt: '2026-03-01T00:00:00Z' }),
	c('v1', { type: 'video', difficulty: 'intermediate', genre: 'Science & Knowledge', createdAt: '2026-02-01T00:00:00Z' }),
	c('n1', { type: 'video_native', difficulty: 'advanced', genre: 'tech', createdAt: '2026-01-15T00:00:00Z' }),
	c('a1', { type: 'audio', difficulty: 'Beginner', genre: ' Music ', createdAt: null })
];
const ids = (x: LessonCard[]) => x.map((l) => l.id);

describe('filterLessons (HomeScreen filterLessons)', () => {
	it('no filter keeps everything, newest first, lessons without a date last; Oldest reverses', () => {
		expect(ids(filterLessons(L, DEFAULT_FILTERS))).toEqual(['t1', 'v1', 'n1', 'a1']);
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, sort: 'Oldest' }))).toEqual(['a1', 'n1', 'v1', 't1']);
	});
	it('content type: Videos includes native videos, Audio and Text are exact', () => {
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, global: 'Videos' }))).toEqual(['v1', 'n1']);
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, global: 'Audio' }))).toEqual(['a1']);
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, global: 'Text' }))).toEqual(['t1']);
	});
	it('difficulty ignores case; the CEFR level maps A to beginner, B to intermediate, C to advanced', () => {
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, difficulty: 'beginner' }))).toEqual(['t1', 'a1']);
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, level: 'A2' }))).toEqual(['t1', 'a1']);
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, level: 'B1' }))).toEqual(['v1']);
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, level: 'C2' }))).toEqual(['n1']);
	});
	it('genre matches the key or the display name of the category, trimmed and case blind', () => {
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, genre: 'science' }))).toEqual(['v1']);
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, genre: 'tech' }))).toEqual(['n1']);
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, genre: 'music' }))).toEqual(['a1']);
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, genre: 'history' }))).toEqual([]);
	});
	it('filters combine; sort alone is not filtering; the category list has the 20 Flutter genres', () => {
		expect(ids(filterLessons(L, { ...DEFAULT_FILTERS, global: 'Videos', level: 'B2' }))).toEqual(['v1']);
		expect(isFiltering({ ...DEFAULT_FILTERS, sort: 'Oldest' })).toBe(false);
		expect(isFiltering({ ...DEFAULT_FILTERS, genre: 'music' })).toBe(true);
		expect(GENRE_CATEGORIES).toHaveLength(20);
	});
});
