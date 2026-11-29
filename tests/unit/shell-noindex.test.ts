import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('merge-into-hosting: the shell is noindex in its raw HTML', () => {
	it('adds one robots noindex tag to /_shell.html, once, and leaves other pages alone', () => {
		const root = mkdtempSync(join(tmpdir(), 'fluly-merge-'));
		try {
			mkdirSync(join(root, 'b/client'), { recursive: true });
			mkdirSync(join(root, 'b/prerendered'), { recursive: true });
			const page = '<!doctype html><html><head><title>x</title></head><body></body></html>';
			writeFileSync(join(root, 'b/prerendered/_shell.html'), page);
			writeFileSync(join(root, 'b/prerendered/about.html'), page);
			const run = () => execFileSync('node', ['scripts/merge-into-hosting.mjs', join(root, 'out')], { env: { ...process.env, FLULY_BUILD_DIR: join(root, 'b') }, stdio: 'pipe' });
			run();
			run();
			const shell = readFileSync(join(root, 'out/_shell.html'), 'utf8');
			expect(shell.match(/<meta name="robots" content="noindex"/g)).toHaveLength(1);
			expect(shell.indexOf('robots')).toBeLessThan(shell.indexOf('<title>'));
			expect(readFileSync(join(root, 'out/about.html'), 'utf8')).not.toContain('robots');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
