import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const cfg = JSON.parse(readFileSync('hosting/firebase.proposed.json', 'utf8')).hosting[0] as { rewrites: Array<{ source: string; destination?: string; run?: unknown }> };

describe('static SPA shell for browser-only parameterised routes', () => {
	it('the proposed rewrites send them to /_shell.html, never to the run service', () => {
		for (const source of ['/profile/**', '/profile-details/**', '/playlist/**', '/quiz/**', '/speak/room/**', '/r/**']) {
			const r = cfg.rewrites.find((x) => x.source === source);
			expect(r, source).toBeTruthy();
			expect(r!.destination).toBe('/_shell.html');
			expect(r!.run).toBeUndefined();
		}
		// they must come before any catch-all that could take them
		const idx = (s: string) => cfg.rewrites.findIndex((x) => x.source === s);
		expect(idx('/profile/**')).toBeLessThan(idx('/lesson/**'));
	});

	it.skipIf(!existsSync('build/prerendered/_shell.html'))('the built shell is a client-resolved page and is copied into the merged hosting output', () => {
		const html = readFileSync('build/prerendered/_shell.html', 'utf8');
		expect(html).toContain('kit.start(app, element)'); // no baked-in node ids: the client resolves the URL it was loaded at
		const out = mkdtempSync(join(tmpdir(), 'fluly-shell-'));
		try {
			execFileSync('node', ['scripts/merge-into-hosting.mjs', out], { stdio: 'pipe' });
			expect(existsSync(join(out, '_shell.html'))).toBe(true);
		} finally {
			rmSync(out, { recursive: true, force: true });
		}
	});
});
