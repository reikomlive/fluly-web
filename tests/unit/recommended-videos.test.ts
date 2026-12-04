import { describe, expect, it } from 'vitest';
import type { LessonCard } from '../../src/lib/domain/card';
import { DEFAULT_VIDEO_FILTERS, filterRecommendedVideos, hasActiveVideoFilters } from '../../src/lib/domain/recommended-videos';
import { videoIdentity } from '../../src/lib/domain/video-identity';

const c = (id: string, o: Partial<LessonCard> = {}): LessonCard => ({ id, title: id, language: 'fr', type: 'video', owner: 'system_native', imageUrl: null, difficulty: 'beginner', genre: 'science', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2026-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'video', ...o });
const ids = (x: LessonCard[]) => x.map((l) => l.id);
const L = [
	c('a', { title: 'Le chat', createdAt: '2026-01-01T00:00:00Z', tags: ['Animaux'] }),
	c('b', { title: 'La mer', difficulty: 'intermediate', genre: 'travel', createdAt: '2026-03-01T00:00:00Z', seriesTitle: 'Voyages' }),
	c('c', { title: 'Le vent', difficulty: 'advanced', createdAt: '2026-02-01T00:00:00Z' }),
	c('story', { type: 'text', mediaKind: 'none', title: 'Un conte' })
];

describe('filterRecommendedVideos (RecommendedVideosScreen._filterVideos)', () => {
	it('keeps the ranking, videos only', () => {
		expect(ids(filterRecommendedVideos(L, DEFAULT_VIDEO_FILTERS))).toEqual(['a', 'b', 'c']);
	});
	it('shows each video once, and not the excluded one (today)', () => {
		const twin = c('a2', { imageUrl: 'https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg' });
		const same = c('a3', { id: 'yt_abcdefghijk' });
		expect(ids(filterRecommendedVideos([twin, same, L[1]], DEFAULT_VIDEO_FILTERS))).toEqual(['a2', 'b']);
		expect(ids(filterRecommendedVideos([twin, L[1]], DEFAULT_VIDEO_FILTERS, videoIdentity(twin)))).toEqual(['b']);
	});
	it('searches the title, genre, series title and tags, case-insensitively', () => {
		const q = (query: string) => ids(filterRecommendedVideos(L, { ...DEFAULT_VIDEO_FILTERS, query }));
		expect(q('CHAT')).toEqual(['a']);
		expect(q('travel')).toEqual(['b']);
		expect(q('voyages')).toEqual(['b']);
		expect(q('anim')).toEqual(['a']);
		expect(q('  le ')).toEqual(['a', 'c']);
		expect(q('zzz')).toEqual([]);
	});
	it('filters by difficulty, genre and CEFR level', () => {
		expect(ids(filterRecommendedVideos(L, { ...DEFAULT_VIDEO_FILTERS, difficulty: 'advanced' }))).toEqual(['c']);
		expect(ids(filterRecommendedVideos(L, { ...DEFAULT_VIDEO_FILTERS, genre: 'travel' }))).toEqual(['b']);
		expect(ids(filterRecommendedVideos(L, { ...DEFAULT_VIDEO_FILTERS, level: 'B2' }))).toEqual(['b']);
	});
	it('sorts Newest and Oldest by date; Recommended is the given order', () => {
		expect(ids(filterRecommendedVideos(L, { ...DEFAULT_VIDEO_FILTERS, sort: 'Newest' }))).toEqual(['b', 'c', 'a']);
		expect(ids(filterRecommendedVideos(L, { ...DEFAULT_VIDEO_FILTERS, sort: 'Oldest' }))).toEqual(['a', 'c', 'b']);
	});
	it('a sort alone is not a filter', () => {
		expect(hasActiveVideoFilters({ ...DEFAULT_VIDEO_FILTERS, sort: 'Oldest' })).toBe(false);
		expect(hasActiveVideoFilters({ ...DEFAULT_VIDEO_FILTERS, query: ' x ' })).toBe(true);
		expect(hasActiveVideoFilters({ ...DEFAULT_VIDEO_FILTERS, query: '  ' })).toBe(false);
	});
});
