import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('merge-into-hosting', () => {
	let tmp = '';
	let out = '';
	const put = (p: string, body = 'x') => {
		mkdirSync(join(tmp, p, '..'), { recursive: true });
		writeFileSync(join(tmp, p), body);
	};
	beforeAll(() => {
		tmp = mkdtempSync(join(tmpdir(), 'fluly-merge-'));
		out = join(tmp, 'public');
		put('build/client/_app/immutable/entry/start.js');
		put('build/client/favicon.svg');
		put('build/prerendered/index.html');
		put('build/prerendered/about.html');
		put('build/prerendered/about.html.br');
		put('build/prerendered/about/__data.json');
		put('build/prerendered/lesson/story_en_1.html');
		put('build/prerendered/lesson/story_en_1.html.gz');
		put('build/prerendered/lesson/story_en_1/__data.json', '{"type":"data"}');
		put('build/prerendered/lesson/story_en_1/__data.json.br');
		put('build/prerendered/lesson/story_fr_0011_père-et-fils.html');
		put('build/prerendered/lesson/story_fr_0011_père-et-fils/__data.json');
		execFileSync('node', [resolve('scripts/merge-into-hosting.mjs'), out], { env: { ...process.env, FLULY_BUILD_DIR: join(tmp, 'build') }, stdio: 'pipe' });
	});
	afterAll(() => rmSync(tmp, { recursive: true, force: true }));

	it('publishes lesson pages and their __data.json (client-side lesson navigation is served statically)', () => {
		for (const p of ['lesson/story_en_1.html', 'lesson/story_en_1/__data.json', 'lesson/story_fr_0011_père-et-fils/__data.json']) expect(existsSync(join(out, p)), p).toBe(true);
	});
	it('skips marketing __data.json and precompressed copies, keeps client assets and pages', () => {
		expect(existsSync(join(out, 'about/__data.json'))).toBe(false);
		for (const p of ['about.html.br', 'lesson/story_en_1.html.gz', 'lesson/story_en_1/__data.json.br']) expect(existsSync(join(out, p)), p).toBe(false);
		for (const p of ['index.html', 'about.html', 'favicon.svg', '_app/immutable/entry/start.js']) expect(existsSync(join(out, p)), p).toBe(true);
	});
	it('the proposed Hosting config carries a rule for /lesson/**/__data.json', async () => {
		const cfg = JSON.parse((await import('node:fs')).readFileSync('hosting/firebase.proposed.json', 'utf8'));
		const rule = cfg.hosting[0].headers.find((h: { source: string }) => h.source === '/lesson/**/__data.json');
		expect(rule).toBeTruthy();
	});
});
