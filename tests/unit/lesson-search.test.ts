import { describe, expect, it } from 'vitest';
import { isEmptyCatalogVideo, mergeResults, remoteKeyword, searchOwn } from '../../src/lib/domain/lesson-search';

const c = (id: string, title = id, genre = 'general') => ({ id, title, genre });

describe('lesson search', () => {
	it('merges local hits first and drops remote duplicates by id', () => {
		const out = mergeResults([c('a'), c('b')], [c('b', 'again'), c('x'), c('x'), c('y')]);
		expect(out.map((l) => l.id)).toEqual(['a', 'b', 'x', 'y']);
		expect(out[1].title).toBe('b');
	});
	it('runs the fallback only for two or more characters and under five local hits', () => {
		expect(remoteKeyword(' Ca ', 4)).toBe('ca');
		expect(remoteKeyword('c', 0)).toBeNull();
		expect(remoteKeyword('   ', 0)).toBeNull();
		expect(remoteKeyword('cat', 5)).toBeNull();
	});
	it('matches own lessons by title or genre', () => {
		const list = [c('1', 'Le Chat', 'story'), c('2', 'Dog', 'Animals'), c('3', 'Sun', 'weather')];
		expect(searchOwn(list, 'chat').map((l) => l.id)).toEqual(['1']);
		expect(searchOwn(list, 'ANIMAL').map((l) => l.id)).toEqual(['2']);
		expect(searchOwn(list, '')).toEqual([]);
	});
	it('hides catalogue videos without text only', () => {
		const base = { userId: 'system', videoUrl: 'https://y/x', type: 'video', sentences: [], transcript: [], content: '' };
		expect(isEmptyCatalogVideo(base)).toBe(true);
		expect(isEmptyCatalogVideo({ ...base, content: 'Hello' })).toBe(false);
		expect(isEmptyCatalogVideo({ ...base, type: 'podcast' })).toBe(false);
		expect(isEmptyCatalogVideo({ ...base, userId: 'u1' })).toBe(false);
	});
});
