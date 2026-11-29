// Keeps only the keys the web app uses from the Flutter translation files (flat keys = English source strings),
// so each locale ships a few KB instead of 60-100 KB. Keys with Dart interpolation ("${") are skipped.
// Usage: tsx scripts/prune-translations.ts   (reads $FLULY_CODEBASE_DIR/apps/fluly/assets/translations)
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { usedKeys } from './lib/i18n-keys';

const root = resolve(import.meta.dirname, '..');
const codebase = process.env.FLULY_CODEBASE_DIR ?? '/Users/mac/projects/fluly_codebase';
const src = resolve(codebase, 'apps/fluly/assets/translations');
const out = join(root, 'src/lib/i18n/locales');
if (!existsSync(src)) {
	// Without the monorepo (a CI checkout) the committed locale files are kept as they are; STRICT_I18N=1 makes this an error.
	if (process.env.STRICT_I18N) throw new Error(`Translations not found: ${src}`);
	console.warn(`i18n: ${src} not found, keeping the committed src/lib/i18n/locales files`);
	process.exit(0);
}

const used = usedKeys(join(root, 'src'));

mkdirSync(out, { recursive: true });
let written = 0;
for (const name of readdirSync(src).filter((n) => n.endsWith('.json'))) {
	const code = name.replace('.json', '');
	if (code === 'en') continue; // English is the key itself
	const all = JSON.parse(readFileSync(join(src, name), 'utf8')) as Record<string, string>;
	const pruned: Record<string, string> = {};
	for (const k of [...used].sort()) if (typeof all[k] === 'string' && all[k] !== k) pruned[k] = all[k];
	// Web-only overlay (src/lib/i18n/web/<code>.json): strings the shared Flutter files do not have. The shared file wins when it has the key.
	const overlayPath = join(root, 'src/lib/i18n/web', name);
	if (existsSync(overlayPath)) {
		const overlay = JSON.parse(readFileSync(overlayPath, 'utf8')) as Record<string, string>;
		for (const k of [...used].sort()) if (typeof overlay[k] === 'string' && !(typeof all[k] === 'string')) pruned[k] = overlay[k];
	}
	writeFileSync(join(out, name), JSON.stringify(pruned));
	written++;
}
const enAll = JSON.parse(readFileSync(join(src, 'en.json'), 'utf8')) as Record<string, string>;
const missing = [...used].filter((k) => !(k in enAll));
console.log(`i18n: ${used.size} keys used, ${written} locales written to ${out}`);
if (missing.length) console.log(`i18n: ${missing.length} keys have no Flutter translation (English fallback): ${missing.join(' | ')}`);
