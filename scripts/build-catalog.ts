// Usage: tsx scripts/build-catalog.ts
// Env: FLULY_CODEBASE_DIR (default /Users/mac/projects/fluly_codebase), FLULY_ASSETS_DIR, FLULY_STORYBOOKS_DIR,
//      CATALOG_DIR (default .catalog), FIRESTORE_LESSONS_DIR (default data/firestore-lessons: the synced Firestore lessons)
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalog } from './lib/catalog-builder';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const codebase = process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase';
const assetsDir = process.env.FLULY_ASSETS_DIR ?? resolve(codebase, 'apps/fluly/assets');
const stagedStorybooks = resolve(root, '.cache/storybooks-build/storybooks'); // npm run storybooks
const storybooksDir =
	process.env.FLULY_STORYBOOKS_DIR ??
	(existsSync(stagedStorybooks) ? stagedStorybooks : resolve(codebase, 'apps/fluly/build/web/storybooks'));
const outDir = process.env.CATALOG_DIR ?? resolve(root, '.catalog');

if (!existsSync(assetsDir)) throw new Error(`Catalog assets not found: ${assetsDir}`);
if (!existsSync(storybooksDir)) {
	console.warn(
		`WARNING: storybooks not staged at ${storybooksDir}. Run "npm run storybooks" first; ` +
			'storybook lessons will be missing from the catalog.'
	);
}
const started = Date.now();
const cardsDir = process.env.CARDS_DIR ?? resolve(root, 'static/catalog/cards');
const seriesDir = process.env.SERIES_DIR ?? resolve(root, 'static/catalog/series');
const snapshotDir = process.env.FIRESTORE_LESSONS_DIR ?? resolve(root, 'data/firestore-lessons');
const { ids } = buildCatalog({ assetsDir, storybooksDir, outDir, cardsDir, seriesDir, snapshotDir });
console.log(`catalog: ${ids.length} lessons -> ${outDir} (${Date.now() - started} ms)`);
