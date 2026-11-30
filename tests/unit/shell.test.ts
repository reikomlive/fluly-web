import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

type Site = { rewrites: Array<{ source: string; destination?: string; run?: unknown; function?: unknown }>; headers: Array<{ source?: string; regex?: string; headers: Array<{ key: string; value: string }> }> };
const proposed = JSON.parse(readFileSync('hosting/firebase.proposed.json', 'utf8')).hosting[0] as Site;
const preview = JSON.parse(readFileSync('firebase.preview.json', 'utf8')).hosting as Site;

describe('static SPA shell for browser-rendered paths', () => {
	it('the rewrites send every browser-rendered path, /lesson/** included, to /_shell.html; nothing runs a server', () => {
		for (const source of ['/profile/**', '/profile-details/**', '/playlist/**', '/quiz/**', '/speak/room/**', '/r/**', '/lesson/**']) {
			const r = proposed.rewrites.find((x) => x.source === source);
			expect(r, source).toBeTruthy();
			expect(r!.destination).toBe('/_shell.html');
		}
		for (const cfg of [proposed, preview]) for (const r of cfg.rewrites) expect(r.run ?? r.function, r.source).toBeUndefined();
	});

	it('every route that is not prerendered is browser-only and has a /_shell.html rewrite (static hosting has no server)', () => {
		const files = readdirSync('src/routes', { recursive: true, encoding: 'utf8' }).map((f) => f.split('\\').join('/'));
		const dynamic = files
			.filter((f) => /(^|\/)\+page(\.server)?\.ts$/.test(f) && /export const prerender = false/.test(readFileSync(join('src/routes', f), 'utf8')))
			.map((f) => '/' + f.replace(/\/\+page(\.server)?\.ts$/, '').split('/').filter((s) => !/^\(.+\)$/.test(s)).join('/'));
		expect(dynamic.length).toBeGreaterThan(0);
		for (const route of dynamic) {
			expect(route, route).toMatch(/^\/(?:profile|profile-details|playlist|quiz|r|speak\/room)\/\[/); // all under the (spa) group: ssr = false
			const prefix = route.replace(/\/\[.*$/, '');
			expect(proposed.rewrites.find((r) => r.source === `${prefix}/**`)?.destination, route).toBe('/_shell.html');
		}
		// nothing exports a server endpoint or page that would need a runtime server
		for (const f of files.filter((f) => /\+server\.ts$/.test(f))) expect(readFileSync(join('src/routes', f), 'utf8'), f).toMatch(/export const prerender = true/);
		for (const f of files.filter((f) => /\+(page|layout)\.server\.ts$/.test(f))) expect(readFileSync(join('src/routes', f), 'utf8'), f).not.toMatch(/export const (actions|prerender = (false|'auto'))/);
	});

	it('the notification screens get the HTML cache header like every other app screen', () => {
		for (const cfg of [proposed, preview]) {
			const rule = cfg.headers.find((h) => h.regex?.includes('about|admin'));
			expect(rule, 'the app screens cache rule').toBeTruthy();
			for (const path of ['/notifications/activity', '/notifications/system', '/journey']) expect(new RegExp(rule!.regex!).test(path), path).toBe(true);
		}
	});

	it('the preview channel config has the same rewrites and headers as the proposal', () => {
		expect(preview.rewrites).toEqual(proposed.rewrites);
		expect(preview.headers).toEqual(proposed.headers);
	});

	it('the bundled lesson JSON is not under /lesson/** (the shell rewrite would answer a missing one with HTML)', () => {
		expect(proposed.headers.some((h) => h.source === '/catalog/lessons/**')).toBe(true);
		expect(proposed.headers.some((h) => (h.source ?? h.regex ?? '').includes('__data.json'))).toBe(false);
	});

	it.skipIf(!existsSync('build/prerendered/_shell.html'))('the built shell is a client-resolved page and is copied into the merged hosting output', () => {
		const html = readFileSync('build/prerendered/_shell.html', 'utf8');
		expect(html).toContain('kit.start(app, element)'); // no baked-in node ids: the client resolves the URL it was loaded at
		const out = mkdtempSync(join(tmpdir(), 'fluly-shell-'));
		try {
			execFileSync('node', ['scripts/merge-into-hosting.mjs', out], { stdio: 'pipe' });
			expect(existsSync(join(out, '_shell.html'))).toBe(true);
			expect(existsSync(join(out, '_app/env.js'))).toBe(true);
		} finally {
			rmSync(out, { recursive: true, force: true });
		}
	});
});
