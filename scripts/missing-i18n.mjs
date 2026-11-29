// Lists the t('...') keys used by the web code that have no translation yet in the shared Flutter files or the web overlay (for ar).
// Usage: npx tsx scripts/missing-i18n.mjs
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { usedKeys } from './lib/i18n-keys.ts';
const root = resolve(import.meta.dirname, '..');
const shared = JSON.parse(readFileSync(join(process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase', 'apps/fluly/assets/translations/ar.json'), 'utf8'));
const overlay = JSON.parse(readFileSync(join(root, 'src/lib/i18n/web/ar.json'), 'utf8'));
const missing = [...usedKeys(join(root, 'src'))].filter((k) => typeof shared[k] !== 'string' && typeof overlay[k] !== 'string');
console.log(JSON.stringify(missing));
