import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
		put('build/prerendered/_app/env.js', 'export const env={}');
		put('build/client/favicon.svg');
		put('build/prerendered/index.html');
		put('build/prerendered/_shell.html');
		put('build/prerendered/about.html');
		put('build/prerendered/about.html.br');
		put('build/prerendered/about/__data.json');
		put('build/prerendered/lesson/story_en_1.html');
		put('build/prerendered/lesson/story_en_1.html.gz');
		put('build/prerendered/catalog/lessons/story_en_1.json', '{"id":"story_en_1"}');
		put('build/prerendered/lesson/story_fr_0011_père-et-fils.html');
		put('build/prerendered/catalog/lessons/story_fr_0011_père-et-fils.json', '{}');
		execFileSync('node', [resolve('scripts/merge-into-hosting.mjs'), out], {
			env: { ...process.env, FLULY_BUILD_DIR: join(tmp, 'build'), PUBLIC_MERGE_TEST: 'yes' },
			stdio: 'pipe'
		});
	});
	afterAll(() => rmSync(tmp, { recursive: true, force: true }));

	it('publishes lesson pages, the shell and the bundled lesson JSON (in-app lesson navigation reads it statically)', () => {
		for (const p of ['lesson/story_en_1.html', '_shell.html', 'catalog/lessons/story_en_1.json', 'catalog/lessons/story_fr_0011_père-et-fils.json'])
			expect(existsSync(join(out, p)), p).toBe(true);
	});
	it('skips every __data.json and precompressed copies, keeps client assets and pages', () => {
		expect(existsSync(join(out, 'about/__data.json'))).toBe(false);
		for (const p of ['about.html.br', 'lesson/story_en_1.html.gz']) expect(existsSync(join(out, p)), p).toBe(false);
		for (const p of ['index.html', 'about.html', 'favicon.svg', '_app/immutable/entry/start.js']) expect(existsSync(join(out, p)), p).toBe(true);
	});
	it('writes _app/env.js with the PUBLIC_ variables only ($env/dynamic/public; the app does not start without it)', () => {
		const env = readFileSync(join(out, '_app/env.js'), 'utf8');
		expect(env).toMatch(/^export const env=/);
		expect(env).toContain('"PUBLIC_MERGE_TEST":"yes"');
		expect(env).not.toMatch(/"(?!PUBLIC_)[A-Z_]+":/);
	});
});
