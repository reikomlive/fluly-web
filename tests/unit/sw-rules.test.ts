import { describe, expect, it } from 'vitest';
import { MAX_LESSON_ENTRIES, OFFLINE_URL, cacheNames, isCatalogData, isImmutableAsset, isLessonData, isLessonPage, isStorable, lessonKey, shouldHandle, staleCaches, clearableCaches } from '../../src/lib/sw/rules';

const H = (o: Record<string, string>) => ({ has: (n: string) => n.toLowerCase() in o });
const req = (url: string, headers: Record<string, string> = {}, method = 'GET') => ({ method, url, headers: H(headers) });
const ORIGIN = 'https://fluly.io';

describe('what the worker may handle', () => {
	it('same-origin GET only', () => {
		expect(shouldHandle(req(`${ORIGIN}/lesson/a`), ORIGIN)).toBe(true);
		expect(shouldHandle(req(`${ORIGIN}/lesson/a`, {}, 'POST'), ORIGIN)).toBe(false);
		expect(shouldHandle(req('https://firestore.googleapis.com/v1/x'), ORIGIN)).toBe(false);
		expect(shouldHandle(req('https://abc.supabase.co/functions/v1/premium'), ORIGIN)).toBe(false);
		expect(shouldHandle(req('https://translate.googleapis.com/x'), ORIGIN)).toBe(false);
		expect(shouldHandle(req('https://cdn.example.com/audio.mp3'), ORIGIN)).toBe(false);
	});
	it('never a request with Authorization or Range, never /api', () => {
		expect(shouldHandle(req(`${ORIGIN}/catalog/cards/fr/manifest.json`, { authorization: 'Bearer x' }), ORIGIN)).toBe(false);
		expect(shouldHandle(req(`${ORIGIN}/media/a.wav`, { range: 'bytes=0-1' }), ORIGIN)).toBe(false);
		expect(shouldHandle(req(`${ORIGIN}/api/anything`), ORIGIN)).toBe(false);
	});
	it('path classes', () => {
		expect([isLessonPage('/lesson/abc'), isLessonPage('/lesson/abc/__data.json'), isLessonPage('/lesson')]).toEqual([true, false, false]);
		expect([isLessonData('/catalog/lessons/abc.json'), isLessonData('/catalog/lessons/a.b%C3%A8.json'), isLessonData('/lesson/abc/__data.json'), isLessonData('/catalog/cards/fr/manifest.json')]).toEqual([true, true, false, false]);
		expect([isCatalogData('/catalog/cards/fr/manifest.json'), isCatalogData('/catalog/x.png'), isCatalogData('/catalog/copy/a.json')]).toEqual([true, false, false]);
		expect(isImmutableAsset('/_app/immutable/entry/app.js')).toBe(true);
		expect(OFFLINE_URL).toBe('/offline');
	});
});

describe('what may be stored', () => {
	const res = (status: number, headers: Record<string, string> = {}, type = 'basic') => ({ status, type, headers: { get: (n: string) => headers[n.toLowerCase()] ?? null } });
	it('only plain 200 responses', () => {
		expect(isStorable(res(200))).toBe(true);
		expect(isStorable(res(404))).toBe(false);
		expect(isStorable(res(206))).toBe(false);
		expect(isStorable(res(200, {}, 'opaque'))).toBe(false);
		expect(isStorable(res(200, {}, 'opaqueredirect'))).toBe(false);
	});
	it('honours private, no-store and cookies', () => {
		expect(isStorable(res(200, { 'cache-control': 'private, max-age=0' }))).toBe(false);
		expect(isStorable(res(200, { 'cache-control': 'no-store' }))).toBe(false);
		expect(isStorable(res(200, { 'cache-control': 'public, s-maxage=300' }))).toBe(true);
		expect(isStorable(res(200, { 'set-cookie': 'a=b' }))).toBe(false);
	});
});

describe('clear lesson cache', () => {
	it('removes the lesson and catalog caches of every version and keeps the core precache and foreign caches', () => {
		const keys = [...Object.values(cacheNames('v1')), ...Object.values(cacheNames('v2')), 'fluly_offline_audio_v1', 'other'];
		expect(clearableCaches(keys).sort()).toEqual([cacheNames('v1').catalog, cacheNames('v1').lessons, cacheNames('v2').catalog, cacheNames('v2').lessons].sort());
	});
});

describe('versions and keys', () => {
	it('stale caches are the old versions of ours only', () => {
		const keys = [...Object.values(cacheNames('v1')), ...Object.values(cacheNames('v2')), 'fluly-offline-shell-1', 'other'];
		expect(staleCaches(keys, 'v2').sort()).toEqual(Object.values(cacheNames('v1')).sort());
	});
	it('lesson cache key drops the query string; the cache keeps 30', () => {
		expect(lessonKey(new URL('https://fluly.io/lesson/a?x=1#h'))).toBe('https://fluly.io/lesson/a');
		expect(MAX_LESSON_ENTRIES).toBe(30);
	});
});
