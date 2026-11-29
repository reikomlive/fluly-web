// Stages the public storybook archives for the catalog into .cache/storybooks-build/storybooks (git-ignored), using the monorepo's
// own downloader (apps/fluly/tool/stage_web_storybooks.py: latest GitHub release, size and sha256 checked, cached files kept).
// That tool expects a Flutter Web build folder, so it is given a placeholder one here; the web build no longer depends on a
// Flutter build existing. Offline with a cache: keeps the cache. Offline without one: fails, because lessons would be missing.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const codebase = process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase';
const tool = resolve(codebase, 'apps/fluly/tool/stage_web_storybooks.py');
const stage = resolve('.cache/storybooks-build');
const out = resolve(stage, 'storybooks');
mkdirSync(stage, { recursive: true });
writeFileSync(resolve(stage, 'index.html'), '<!-- placeholder so stage_web_storybooks.py accepts this folder; not a Flutter build -->\n');

const cached = () => existsSync(out) && readdirSync(out).some((f) => f.endsWith('.json.gz'));
try {
	execFileSync('python3', ['-I', tool, stage], { stdio: 'inherit' });
} catch (error) {
	if (!cached()) throw error;
	console.warn(`[storybooks] download failed, using the cached archives in ${out}`);
}
if (!cached()) throw new Error(`[storybooks] no archives in ${out}`);
