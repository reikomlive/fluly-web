import { describe, expect, it } from 'vitest';
import { resolvePlaylistTarget } from '../../src/lib/domain/playlist';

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
