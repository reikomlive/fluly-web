import { describe, expect, it } from 'vitest';
import { lessonHref, listParams, orderByStoredIds, parseListRef, resolvePlaylistTarget } from '../../src/lib/domain/playlist';

describe('/playlist/:type target', () => {
	it('section names are reserved and always mean the section', () => {
		for (const s of ['guided', 'audio', 'stories', 'native', 'other']) expect(resolvePlaylistTarget(s, null)).toEqual({ kind: 'section', section: s });
		expect(resolvePlaylistTarget('stories', 'anything-else')).toEqual({ kind: 'section', section: 'stories' });
	});
	it('any other id is a user playlist, and ?kind=mine forces the lookup even for a section name', () => {
		expect(resolvePlaylistTarget('Kd83hGx0aQ', null)).toEqual({ kind: 'playlist', id: 'Kd83hGx0aQ' });
		expect(resolvePlaylistTarget('stories', 'mine')).toEqual({ kind: 'playlist', id: 'stories' });
	});
});

describe('orderByStoredIds (_orderLessons)', () => {
	it('keeps the stored order, drops ids that were not loaded, and ignores duplicates in the found list', () => {
		const found = [{ id: 'c', n: 1 }, { id: 'a', n: 2 }, { id: 'c', n: 3 }, { id: 'zzz', n: 4 }];
		expect(orderByStoredIds(['a', 'b', 'c'], found)).toEqual([{ id: 'a', n: 2 }, { id: 'c', n: 1 }]);
		expect(orderByStoredIds([], found)).toEqual([]);
	});
});

describe('the playlist context in a lesson URL', () => {
	it('a plain lesson link stays plain, a playlist adds ?list, Play all adds play=1', () => {
		expect(lessonHref('a b', null)).toBe('/lesson/a%20b');
		expect(lessonHref('x', { type: 'audio', lang: 'en' })).toBe('/lesson/x?list=audio&listlang=en');
		expect(lessonHref('x', { type: 'pl1', kind: 'mine', ids: ['a', 'b'] }, true)).toBe('/lesson/x?list=pl1&listkind=mine&listids=a%2Cb&play=1');
		expect(lessonHref('x', null, true)).toBe('/lesson/x?play=1');
	});

	it('parses it back, and ignores a missing or empty list', () => {
		expect(parseListRef(new URLSearchParams('list=audio&listlang=en&listids=a,b,,c'))).toEqual({ type: 'audio', kind: null, lang: 'en', ids: ['a', 'b', 'c'] });
		expect(parseListRef(new URLSearchParams('play=1'))).toBeNull();
		expect(parseListRef(new URLSearchParams('list=%20'))).toBeNull();
		const ref = { type: 'pl1', kind: 'mine', lang: null, ids: ['a'] };
		expect(parseListRef(listParams(ref))).toEqual(ref);
	});
});
