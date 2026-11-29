// What the Hosting config means for lesson URLs, through the same rules engine the e2e server uses (scripts/serve-hosting.mjs).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { globToRegExp, headersFor, route, siteConfig } from '../../scripts/serve-hosting.mjs';

const site = siteConfig(JSON.parse(readFileSync('hosting/firebase.proposed.json', 'utf8')));
let root = '';
const put = (p: string) => {
	mkdirSync(join(root, p, '..'), { recursive: true });
	writeFileSync(join(root, p), p);
};
beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), 'fluly-hosting-'));
	for (const p of ['_shell.html', '404.html', 'lesson/story_en_1.html', 'lesson/a.b.html', 'lesson/père.html', 'catalog/lessons/story_en_1.json', 'about.html']) put(p);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));
const rel = (r: { file?: string }) => r.file?.slice(root.length + 1);

describe('Hosting rules for /lesson', () => {
	it('globs', () => {
		expect(globToRegExp('/lesson/**').test('/lesson/x')).toBe(true);
		expect(globToRegExp('/lesson/**').test('/lessons/x')).toBe(false);
		expect(globToRegExp('**/*.@(html)').test('/a/b.html')).toBe(true);
		expect(globToRegExp('/r/**').test('/room')).toBe(false);
	});
	it('a bundled lesson is its static file (static files win over the rewrite), ids with dots and accents included', () => {
		expect(rel(route(site, root, '/lesson/story_en_1'))).toBe('lesson/story_en_1.html');
		expect(rel(route(site, root, '/lesson/a.b'))).toBe('lesson/a.b.html');
		expect(rel(route(site, root, `/lesson/${encodeURIComponent('père')}`))).toBe('lesson/père.html');
	});
	it('any other lesson id gets the shell with status 200 (the browser reads Firestore)', () => {
		expect(route(site, root, '/lesson/0f8e1c9a-1111-4222-8333-944445555666')).toMatchObject({ status: 200 });
		expect(rel(route(site, root, '/lesson/0f8e1c9a-1111-4222-8333-944445555666'))).toBe('_shell.html');
	});
	it('a missing bundled-lesson JSON is a real 404, never the HTML shell', () => {
		expect(rel(route(site, root, '/catalog/lessons/story_en_1.json'))).toBe('catalog/lessons/story_en_1.json');
		const miss = route(site, root, '/catalog/lessons/not-bundled.json');
		expect(miss.status).toBe(404);
		expect(rel(miss)).toBe('404.html');
	});
	it('/lesson goes home, .html and trailing slashes redirect to the clean URL', () => {
		expect(route(site, root, '/lesson')).toEqual({ status: 301, location: '/' });
		expect(route(site, root, '/lesson/story_en_1.html')).toEqual({ status: 301, location: '/lesson/story_en_1' });
		expect(route(site, root, '/lesson/story_en_1/')).toEqual({ status: 301, location: '/lesson/story_en_1' });
	});
	it('headers: lesson pages and lesson JSON are short-cached, security headers everywhere', () => {
		expect(headersFor(site, '/lesson/x')['cache-control']).toContain('s-maxage=600');
		expect(headersFor(site, '/catalog/lessons/x.json')['cache-control']).toContain('s-maxage=600');
		expect(headersFor(site, '/about')).toMatchObject({ 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN' });
	});
	it('headers: clean URLs and rewritten pages are revalidated by the browser, so a deploy never leaves stale HTML pointing at removed chunks', () => {
		for (const p of ['/', '/home', '/about', '/profile/abc', '/r/room1', '/speak/room/x', '/_shell.html', '/language/fr.html']) {
			expect(headersFor(site, p)['cache-control'], p).toContain('max-age=0');
		}
		expect(headersFor(site, '/_app/immutable/x.js')['cache-control']).toContain('immutable');
		expect(headersFor(site, '/service-worker.js')['cache-control']).toBe('no-cache');
		expect(headersFor(site, '/_app/env.js')['cache-control']).toBe('no-cache');
		expect(headersFor(site, '/_app/version.json')['cache-control']).toBe('no-cache');
		expect(headersFor(site, '/lesson/x')['cache-control']).toContain('s-maxage=600');
		expect(headersFor(site, '/logo.png')['cache-control']).toBeUndefined();
	});
	it('header regexes use only RE2 syntax (Firebase Hosting rejects lookarounds and backreferences at deploy time)', () => {
		for (const h of site.headers ?? []) if (h.regex) expect(h.regex).not.toMatch(/\(\?[=!<]|\\[1-9]/);
	});
	it('the repo firebase.json is the proposed config, with only the fluly.io site (no app target)', () => {
		const live = JSON.parse(readFileSync('firebase.json', 'utf8'));
		expect(live).toEqual(JSON.parse(readFileSync('hosting/firebase.proposed.json', 'utf8')));
		expect(live.hosting).toHaveLength(1);
		expect(live.hosting[0].site).toBe('fluuuly');
	});
});
