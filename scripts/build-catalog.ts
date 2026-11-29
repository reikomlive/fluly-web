// Usage: tsx scripts/build-catalog.ts
// Env: FLULY_CODEBASE_DIR (default /Users/mac/projects/fluly_codebase), FLULY_ASSETS_DIR, FLULY_STORYBOOKS_DIR,
//      CATALOG_DIR (default .catalog)
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalog } from './lib/catalog-builder';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const codebase = process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase';
const assetsDir = process.env.FLULY_ASSETS_DIR ?? resolve(codebase, 'apps/fluly/assets');
const storybooksDir = process.env.FLULY_STORYBOOKS_DIR ?? resolve(codebase, 'apps/fluly/build/web/storybooks');
const outDir = process.env.CATALOG_DIR ?? resolve(root, '.catalog');

if (!existsSync(assetsDir)) throw new Error(`Catalog assets not found: ${assetsDir}`);
if (!existsSync(storybooksDir)) {
	console.warn(
		`WARNING: storybooks not staged at ${storybooksDir}. Run apps/fluly/tool/stage_web_storybooks.py first; ` +
			'storybook lessons will be missing from the catalog.'
	);
}
const started = Date.now();
const cardsDir = process.env.CARDS_DIR ?? resolve(root, 'static/catalog/cards');
const { ids } = buildCatalog({ assetsDir, storybooksDir, outDir, cardsDir });
console.log(`catalog: ${ids.length} lessons -> ${outDir} (${Date.now() - started} ms)`);
