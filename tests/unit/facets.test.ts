import { describe, expect, it } from 'vitest';
import { courseRows, facetsOfCard, genreRows } from '../../src/lib/domain/facets';

const c = (owner: string, genre: string, type = 'video') => ({ owner, genre, type });

describe('facetsOfCard', () => {
	it('puts system, native and course lessons of a known genre in its genre row, the genre trimmed and lower-cased', () => {
		expect(facetsOfCard(c('system', 'science'))).toEqual(['genre/science']);
		expect(facetsOfCard(c('system_native', ' Science '))).toEqual(['genre/science']);
		expect(facetsOfCard(c('system_course', 'tech'))).toEqual(['genre/tech']);
	});
	it('leaves out other owners, unknown genres and empty genres', () => {
		expect(facetsOfCard(c('system_podcast', 'science'))).toEqual([]);
		expect(facetsOfCard(c('user1', 'science'))).toEqual([]);
		expect(facetsOfCard(c('system', 'general'))).toEqual([]);
		expect(facetsOfCard(c('system', 'comprehensible input'))).toEqual([]);
		expect(facetsOfCard(c('system', ''))).toEqual([]);
	});
	it('course lessons of the four row types are also in their course row', () => {
		expect(facetsOfCard(c('system_course', 'science', 'story'))).toEqual(['genre/science', 'course/story']);
		expect(facetsOfCard(c('system_course', 'general', 'grammar'))).toEqual(['course/grammar']);
		expect(facetsOfCard(c('system_course', 'general', 'video'))).toEqual([]);
		expect(facetsOfCard(c('system', 'general', 'story'))).toEqual([]);
	});
});

describe('genreRows and courseRows', () => {
	const facets = { 'genre/tech': { count: 2, pages: 1 }, 'genre/history': { count: 1, pages: 1 }, 'genre/science': { count: 9, pages: 1 }, 'genre/crime': { count: 1, pages: 1 }, 'genre/music': { count: 1, pages: 1 }, 'genre/news': { count: 0, pages: 0 }, 'course/news': { count: 3, pages: 1 }, 'course/story': { count: 1, pages: 1 } };
	it('the first four categories of the app with lessons, in the app order (not by size)', () => {
		expect(genreRows(facets).map((r) => r.facet)).toEqual(['genre/science', 'genre/history', 'genre/tech', 'genre/crime']);
		expect(genreRows(facets)[0].title).toBe('Science & Knowledge');
	});
	it('no row without lessons', () => {
		expect(genreRows(undefined)).toEqual([]);
		expect(genreRows({})).toEqual([]);
	});
	it('course rows come in the order Stories, News, Bites, Grammar Tips', () => {
		expect(courseRows(facets)).toEqual([{ title: 'Stories', facet: 'course/story' }, { title: 'News', facet: 'course/news' }]);
		expect(courseRows(undefined)).toEqual([]);
	});
});
