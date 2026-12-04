import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ release: null as null | (() => void), blobs: new Map<string, Blob>() }));
vi.mock('../../src/lib/features/downloads/store', () => ({
	readBlob: async (k: string) => store.blobs.get(k) ?? null,
	writeBlob: (k: string, b: Blob) =>
		new Promise<void>((resolve) => {
			store.release = () => (store.blobs.set(k, b), resolve());
		}),
	deleteBlob: async (k: string) => void store.blobs.delete(k)
}));

const lesson = { id: 'ep1', title: 'Episode', language: 'fr', imageUrl: null, videoUrl: 'https://cdn.example/ep1.mp3', type: 'audio', userId: 'system_podcast', source: 'podcast_rss', metadata: {}, seriesId: null, seriesTitle: null, createdAt: '2026-01-01T00:00:00Z' };

describe('a download canceled while its file is being written', () => {
	beforeEach(() => {
		store.release = null;
		store.blobs.clear();
		const mem = new Map<string, string>();
		vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
		vi.stubGlobal('fetch', async (_u: unknown, init?: RequestInit) => (init?.method === 'HEAD' ? new Response(null, { status: 200 }) : new Response(new Uint8Array(4096), { status: 200, headers: { 'content-type': 'audio/mpeg' } })));
	});
	afterEach(() => vi.unstubAllGlobals());

	it('deletes the stored file and is not marked completed', async () => {
		const { offlineAudio } = await import('../../src/lib/features/downloads/service.svelte');
		await offlineAudio.enqueue(lesson as never);
		await vi.waitFor(() => expect(store.release).not.toBeNull());
		offlineAudio.cancel('ep1');
		store.release!();
		await vi.waitFor(() => expect(store.blobs.size).toBe(0));
		expect(offlineAudio.snapshotOf(lesson as never)?.state).toBe('canceled');
	});
});
