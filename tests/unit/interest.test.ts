import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { affinitiesFromDocs, canTrack, interestProfile, normalizeTopicKey, sessionDeltas, topicKeysForLesson, topicWrites } from '../../src/lib/domain/interest';
import type { RecLesson } from '../../src/lib/domain/recommendation';
import { SessionTracker, clearSignalCaches, loadInterestProfile, recordVideoOpened, recordVideoSession } from '../../src/lib/features/recommendation/signals';
import type { Backend } from '../../src/lib/firebase/backend';

const dir = new URL('./fixtures/', import.meta.url);
const input = JSON.parse(readFileSync(new URL('interest-golden.input.json', dir), 'utf8'));
const golden = JSON.parse(readFileSync(new URL('interest-golden.json', dir), 'utf8'));
const lessons: RecLesson[] = input.lessons.map((l: { title: string; genre: string; tags: string[]; seriesTitle: string | null }, i: number) => ({
	id: `l${i}`, title: l.title, genre: l.genre, tags: l.tags, seriesTitle: l.seriesTitle, metadata: {}, difficulty: 'b1', createdAt: null, text: ''
}));

describe('interest profile matches the real Dart RecommendationInterestProfile and signal service arithmetic', () => {
	it('normalizeTopicKey', () => {
		for (const [raw, want] of Object.entries(golden.normalized)) expect(normalizeTopicKey(raw)).toBe(want);
	});
	it(`topic keys of ${lessons.length} lessons`, () => {
		lessons.forEach((l, i) => expect(topicKeysForLesson(l)).toEqual(golden.keys[i]));
	});
	it('decayed affinities and affinityFor, 40 profiles', () => {
		const now = new Date(input.now);
		input.profiles.forEach((p: { docs: Array<{ id: string; data: Record<string, unknown> }>; lessonIdx: number[] }, n: number) => {
			const docs = p.docs.map((d) => {
				const data = { ...d.data };
				const t = data.lastInteractionAt as { sec?: number; iso?: string } | undefined;
				if (t?.sec !== undefined) data.lastInteractionAt = { seconds: t.sec };
				else if (t?.iso !== undefined) data.lastInteractionAt = t.iso;
				return { id: d.id, data };
			});
			const map = affinitiesFromDocs(docs, now);
			const want = golden.profiles[n].affinities as Record<string, number>;
			expect([...map.keys()].sort()).toEqual(Object.keys(want).sort());
			for (const [k, v] of Object.entries(want)) expect(map.get(k)).toBeCloseTo(v, 12);
			const profile = interestProfile(map);
			p.lessonIdx.forEach((li, j) => expect(profile.affinityFor(lessons[li])).toBeCloseTo(golden.profiles[n].scores[j], 12));
		});
	});
	it('session deltas and topic writes, 60 sessions', () => {
		input.sessions.forEach((s: Record<string, unknown> & { lessonIdx: number }, i: number) => {
			const g = golden.sessions[i];
			const d = sessionDeltas(s as never);
			expect(d.affinity).toBeCloseTo(g.affinity, 12);
			for (const k of ['readerSeconds', 'listeningSeconds', 'vocabularyLookups', 'unknownVocabularyLookups', 'wordsLearned', 'completions', 'bounces'] as const) expect(d[k]).toBe(g[k]);
			const w = topicWrites(lessons[s.lessonIdx], d);
			expect(w.map((x) => x.docId)).toEqual(g.docIds);
			if (g.perTopicAffinity !== null) w.forEach((x) => expect(x.increments.affinity).toBeCloseTo(g.perTopicAffinity, 12));
		});
	});
});

type Topic = { docId: string; topic: string; increments: Record<string, number> };
function stubBackend(opts: { topics?: Array<{ id: string; data: Record<string, unknown> }>; fail?: boolean } = {}) {
	const writes: Array<{ uid: string; lang: string; writes: Topic[] }> = [];
	let reads = 0;
	const backend = {
		async getInterestTopics() {
			reads++;
			return opts.topics ?? [];
		},
		async writeInterestTopics(uid: string, lang: string, w: Topic[]) {
			if (opts.fail) return false;
			writes.push({ uid, lang, writes: w });
			return true;
		}
	} as unknown as Backend;
	return { backend, writes, reads: () => reads };
}
const video = { id: 'v1', type: 'video', language: 'fr-FR', title: 'Cooking pasta', genre: 'Food', tags: [], seriesTitle: null };

describe('signal service', () => {
	it('only signed-in people and video lessons are tracked', () => {
		expect(canTrack('u', 'v', 'Video')).toBe(true);
		expect(canTrack(null, 'v', 'video')).toBe(false);
		expect(canTrack('guest', 'v', 'video')).toBe(false);
		expect(canTrack('u', ' ', 'video')).toBe(false);
		expect(canTrack('u', 'v', 'text')).toBe(false);
	});
	it('an open writes one merge per topic under the language key, a guest or a text lesson writes nothing', async () => {
		const s = stubBackend();
		await recordVideoOpened(s.backend, 'u1', video);
		await recordVideoOpened(s.backend, 'guest', video);
		await recordVideoOpened(s.backend, 'u1', { ...video, type: 'text' });
		expect(s.writes).toHaveLength(1);
		expect(s.writes[0].lang).toBe('fr');
		expect(s.writes[0].writes.map((w) => w.docId)).toEqual(['food', 'cooking', 'pasta']);
		expect(s.writes[0].writes[0].increments).toMatchObject({ opens: 1, affinity: 1 / 3 });
	});
	it('a write failure never throws', async () => {
		const s = stubBackend({ fail: true });
		await expect(recordVideoSession(s.backend, 'u1', video, { readerSeconds: 100, listeningSeconds: 0, vocabularyLookups: 1, unknownVocabularyLookups: 1, wordsLearned: 0, completed: true })).resolves.toBeUndefined();
	});
	it('the profile is read once for two minutes, empty for guests and when nothing is stored', async () => {
		clearSignalCaches();
		const s = stubBackend({ topics: [{ id: 'food', data: { topic: 'food', affinity: 5, lastInteractionAt: { seconds: Date.parse('2026-11-28T00:00:00Z') / 1000 } } }] });
		const now = new Date('2026-11-29T00:00:00Z');
		const p = await loadInterestProfile(s.backend, 'u1', 'fr', now);
		expect(p.affinityFor(lessons.find((l) => topicKeysForLesson(l).includes('food')) ?? ({ ...lessons[0], genre: 'Food' }))).toBeGreaterThan(0);
		await loadInterestProfile(s.backend, 'u1', 'fr', now);
		expect(s.reads()).toBe(1);
		expect((await loadInterestProfile(s.backend, 'guest', 'fr')).affinityFor(lessons[0])).toBe(0);
		expect(s.reads()).toBe(1);
	});
	it('session tracker: counts distinct lookups, stops the clock while hidden, finishes once', () => {
		let t = 0;
		const tr = new SessionTracker(() => t);
		t = 10_000;
		tr.pause();
		t = 50_000;
		tr.resume();
		t = 55_000;
		tr.recordVocabularyLookup('Chat', true);
		tr.recordVocabularyLookup('chat', false);
		tr.recordVocabularyLookup('chien', false);
		const s = tr.finish(20, 2, false)!;
		expect(s).toEqual({ readerSeconds: 15, listeningSeconds: 20, vocabularyLookups: 2, unknownVocabularyLookups: 2, wordsLearned: 2, completed: false });
		expect(tr.finish(1, 1, true)).toBeNull();
	});
});
