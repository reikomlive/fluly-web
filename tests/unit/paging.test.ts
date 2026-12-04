// Own lessons and playlists are read without a limit (as Flutter does): a cursor walks every page, up to a safety cap.
import { afterEach, describe, expect, it } from 'vitest';
import { LIST_CAP, OWN_LESSON_PAGE, PLAYLIST_PAGE, readAllPages } from '../../src/lib/firebase/paging';
import { createFakeBackend } from '../../src/lib/firebase/fake-backend';

const source = (n: number, size: number) => {
	const reads: number[] = [];
	const read = async (cursor: number | null) => {
		const from = cursor ?? 0;
		reads.push(from);
		return { items: Array.from({ length: Math.min(size, n - from) }, (_, i) => from + i), next: from + size < n ? from + size : null };
	};
	return { read, reads };
};

describe('readAllPages', () => {
	it('walks every page with the cursor and returns the documents in order', async () => {
		const s = source(230, 100);
		const all = await readAllPages(s.read);
		expect(all).toHaveLength(230);
		expect(all[0]).toBe(0);
		expect(all[229]).toBe(229);
		expect(s.reads).toEqual([0, 100, 200]);
	});
	it('an exact multiple of the page ends on the empty page, not before', async () => {
		const reads: Array<number | null> = [];
		const all = await readAllPages(async (cursor: number | null) => {
			reads.push(cursor);
			return cursor === null ? { items: Array(50).fill(1), next: 50 } : { items: [], next: null };
		});
		expect(all).toHaveLength(50);
		expect(reads).toEqual([null, 50]);
	});
	it('stops at the safety cap and cuts the list to it', async () => {
		const s = source(5000, 100);
		const all = await readAllPages(s.read);
		expect(all).toHaveLength(LIST_CAP);
		expect(s.reads).toHaveLength(LIST_CAP / 100);
	});
});

describe('the fake backend reads lists in pages like the real one', () => {
	afterEach(() => void delete (globalThis as { window?: unknown }).window);
	it('130 own lessons and 120 playlists come back whole, in several pages', async () => {
		const userLessons: Record<string, Record<string, unknown>> = {};
		for (let i = 0; i < 130; i++) userLessons[`l${i}`] = { userId: 'u1', language: 'fr', title: `L${i}`, createdAt: new Date(2026, 0, 1, 0, i).toISOString() };
		const playlistDocs: Record<string, Record<string, unknown>> = {};
		for (let i = 0; i < 120; i++) playlistDocs[`u1/p${i}`] = { name: `P${i}`, language: 'fr', lessonIds: [] };
		(globalThis as { window?: unknown }).window = { __flulyFakeSeed: { sessionUid: 'u1', users: { u1: { email: 'a@b.c' } }, userLessons, playlistDocs }, addEventListener() {}, localStorage: { getItem: () => null, setItem() {} } };
		const b = createFakeBackend();
		expect(await b.listOwnLessons('u1', 'fr')).toHaveLength(130);
		expect(await b.listPlaylists('u1', 'fr')).toHaveLength(120);
		const reads = (globalThis as unknown as { window: { __flulyFake: { pageReads: Array<{ list: string; from: number }> } } }).window.__flulyFake.pageReads;
		expect(reads.filter((r) => r.list === 'ownLessons').map((r) => r.from)).toEqual([0, OWN_LESSON_PAGE]);
		expect(reads.filter((r) => r.list === 'playlists').map((r) => r.from)).toEqual([0, PLAYLIST_PAGE, 2 * PLAYLIST_PAGE]);
	});
});
