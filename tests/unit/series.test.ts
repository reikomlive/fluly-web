import { describe, expect, it } from 'vitest';
import type { LessonCard } from '../../src/lib/domain/card';
import { dedupeSeries, episodesOf, isSeriesVideo, seriesEpisodes, seriesKey } from '../../src/lib/domain/series';

const c = (id: string, o: Partial<LessonCard> = {}): LessonCard => ({ id, title: id, language: 'fr', type: 'video', owner: 'system_native', imageUrl: null, difficulty: 'beginner', genre: 'science', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: null, createdAtKind: 'missing', mediaKind: 'video', ...o });
const ids = (x: LessonCard[]) => x.map((l) => l.id);

describe('episodesOf (showPlaylistBottomSheet)', () => {
	const pool = [c('e3', { seriesId: 's1', seriesIndex: 3 }), c('x'), c('e1', { seriesId: 's1', seriesIndex: 1 }), c('o1', { seriesId: 's2', seriesIndex: 1 }), c('e2', { seriesId: 's1', seriesIndex: 2 }), c('e1', { seriesId: 's1', seriesIndex: 1 })];
	it('lists the series of the lesson, ordered by series index, each lesson once', () => {
		expect(ids(episodesOf(pool[0], pool))).toEqual(['e1', 'e2', 'e3']);
		expect(ids(episodesOf(pool[3], pool))).toEqual(['o1']);
	});
	it('episodes without an index keep the order they were loaded in', () => {
		const p = [c('a', { seriesId: 's' }), c('b', { seriesId: 's' }), c('d', { seriesId: 's', seriesIndex: 1 })];
		expect(ids(episodesOf(p[0], p))).toEqual(['a', 'b', 'd']);
	});
	it('a lesson without a series is grouped with the lessons of its level', () => {
		const p = [c('a', { difficulty: 'beginner' }), c('b', { difficulty: 'advanced' }), c('d', { difficulty: 'beginner' })];
		expect(seriesKey(p[0])).toBe('level_beginner');
		expect(ids(episodesOf(p[0], p))).toEqual(['a', 'd']);
	});
});

describe('isSeriesVideo', () => {
	it('is true for a video with a series only', () => {
		expect(isSeriesVideo(c('a', { seriesId: 's' }))).toBe(true);
		expect(isSeriesVideo(c('a'))).toBe(false);
		expect(isSeriesVideo(c('a', { seriesId: '' }))).toBe(false);
		expect(isSeriesVideo(c('a', { seriesId: 's', type: 'audio', mediaKind: 'audio' }))).toBe(false);
	});
});

describe('dedupeSeries (deduplicateSeries)', () => {
	it('keeps standalone lessons and the first lesson of each series, in order', () => {
		const l = [c('a'), c('s1a', { seriesId: 's1' }), c('b'), c('s1b', { seriesId: 's1' }), c('s2a', { seriesId: 's2' }), c('', {}), c('e', { seriesId: '' })];
		expect(ids(dedupeSeries(l))).toEqual(['a', 's1a', 'b', 's2a', 'e']);
	});
	it('is empty for no lessons', () => {
		expect(dedupeSeries([])).toEqual([]);
	});
});

describe('seriesEpisodes (the build\'s series file)', () => {
	it('orders by series index and lists each lesson once', () => {
		const l = [c('e3', { seriesId: 's', seriesIndex: 3 }), c('e1', { seriesId: 's', seriesIndex: 1 }), c('e2', { seriesId: 's', seriesIndex: 2 }), c('e1', { seriesId: 's', seriesIndex: 1 })];
		expect(ids(seriesEpisodes(l))).toEqual(['e1', 'e2', 'e3']);
	});
});
