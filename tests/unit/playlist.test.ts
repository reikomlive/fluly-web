import { describe, expect, it } from 'vitest';
import { orderByStoredIds, resolvePlaylistTarget } from '../../src/lib/domain/playlist';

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
