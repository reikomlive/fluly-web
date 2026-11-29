// Builds a tiny catalog from tests/e2e/fixtures through the real catalog builder (so e2e exercises the same path).
import { resolve } from 'node:path';
import { buildCatalog } from '../../scripts/lib/catalog-builder';

const root = resolve(import.meta.dirname, '../..');
const out = resolve(root, process.env.CATALOG_DIR ?? '.catalog-e2e');
const { ids } = buildCatalog({
	assetsDir: resolve(root, 'tests/e2e/fixtures/assets'),
	storybooksDir: resolve(root, 'tests/e2e/fixtures/storybooks'),
	outDir: out
});
console.log(`e2e catalog: ${ids.length} lessons -> ${out}`);
