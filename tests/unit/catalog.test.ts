// The build catalog must equal apps/fluly/tool/stage_web_offline.py `stage_lesson_index`.
// The reference index is produced by CALLING that Python function against a temp "build" folder that
// symlinks the real assets and staged storybooks (nothing is written into apps/fluly/build).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCatalog } from '../../scripts/lib/catalog-builder';

const codebase = process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase';
const assets = resolve(codebase, 'apps/fluly/assets');
const storybooks = resolve(codebase, 'apps/fluly/build/web/storybooks');
const script = resolve(codebase, 'apps/fluly/tool/stage_web_offline.py');
const available = existsSync(assets) && existsSync(storybooks) && existsSync(script);

describe.skipIf(!available)('build catalog vs stage_web_offline.py', () => {
	let tmp = '';
	let reference: Record<string, [string, string, string]>;
	let built: ReturnType<typeof buildCatalog>;

	beforeAll(() => {
		tmp = mkdtempSync(join(tmpdir(), 'fluly-ref-'));
		mkdirSync(join(tmp, 'assets'), { recursive: true });
		// stage_lesson_index reads <build>/assets/assets/<catalog> and <build>/storybooks.
		symlinkSync(assets, join(tmp, 'assets', 'assets'));
		symlinkSync(storybooks, join(tmp, 'storybooks'));
		execFileSync(
			'python3',
			[
				'-I', '-c',
				'import importlib.util,sys,pathlib;'
					+ 'spec=importlib.util.spec_from_file_location("stage",sys.argv[1]);m=importlib.util.module_from_spec(spec);'
					+ 'spec.loader.exec_module(m);m.stage_lesson_index(pathlib.Path(sys.argv[2]))',
				script, tmp
			],
			{ stdio: 'pipe' }
		);
		reference = JSON.parse(readFileSync(join(tmp, 'assets', 'web-lesson-index.json'), 'utf8'));
		built = buildCatalog({ assetsDir: assets, storybooksDir: storybooks, outDir: null });
	});
	afterAll(() => rmSync(tmp, { recursive: true, force: true }));

	it('has the same id set', () => {
		expect(new Set(built.ids)).toEqual(new Set(Object.keys(reference)));
		expect(built.ids.length).toBe(Object.keys(reference).length);
		expect(built.ids.length).toBeGreaterThan(5000);
	});
	it('has the same record for every id (path, language, owner: first id wins)', () => {
		expect(built.index).toEqual(reference);
	});
});
