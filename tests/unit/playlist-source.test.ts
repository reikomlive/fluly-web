import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LessonCard } from '../../src/lib/domain/card';

const pages: Record<string, LessonCard[]> = {};
let all: LessonCard[] = [];
vi.mock('../../src/lib/features/home/catalog-client', () => ({
	loadAll: async () => all,
	loadManifest: async () => ({ language: 'en', total: 0, pageSize: 50, sections: { audio: { count: 120, pages: 3 } } }),
	loadPage: async (_l: string, s: string, n: number) => pages[`${s}/${n}`] ?? []
}));
vi.mock('../../src/lib/firebase/backend', () => ({ getBackend: async () => ({}) }));

const card = (id: string, owner: string): LessonCard => ({ id, owner, language: 'English', title: id }) as LessonCard;
const { loadSectionCards } = await import('../../src/lib/features/playlist/playlist-source');

describe('loadSectionCards', () => {
	beforeEach(() => {
		all = [];
		for (const k of Object.keys(pages)) delete pages[k];
	});
	it('returns the whole section from all.json, in order, whatever is in the first pages', () => {
		all = Array.from({ length: 120 }, (_, i) => card(`a${i}`, 'system_podcast'));
		all.splice(5, 0, card('g1', 'system'));
		return loadSectionCards('en', 'audio').then((got) => {
			expect(got.length).toBe(120);
			expect(got[0].id).toBe('a0');
			expect(got[119].id).toBe('a119');
			expect(got.some((c) => c.id === 'g1')).toBe(false);
		});
	});
	it('with ids, finds them on any page of the language', async () => {
		all = [...Array.from({ length: 100 }, (_, i) => card(`a${i}`, 'system_podcast')), card('late', 'system_podcast'), card('x', 'system')];
		expect((await loadSectionCards('en', 'audio', ['late', 'x'])).map((c) => c.id).sort()).toEqual(['late', 'x']);
	});
	it('falls back to the section pages when all.json is missing', async () => {
		pages['audio/1'] = [card('p1', 'system_podcast')];
		pages['audio/2'] = [card('p2', 'system_podcast')];
		expect((await loadSectionCards('en', 'audio', ['p2'])).map((c) => c.id)).toEqual(['p1', 'p2']);
	});
});
