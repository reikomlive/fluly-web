// The t('...') keys used by the web code (shared by prune-translations.ts and the key coverage test).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function files(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(join(dir, d.name)) : /\.(svelte|ts)$/.test(d.name) ? [join(dir, d.name)] : []));
}

const KEY = /\bt\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;

export function usedKeys(srcDir: string): Set<string> {
	const used = new Set<string>();
	for (const f of files(srcDir)) {
		if (f.includes('/i18n/locales/') || f.includes('/i18n/web/')) continue;
		for (const m of readFileSync(f, 'utf8').matchAll(KEY)) {
			const key = m[2].replace(/\\(['"`])/g, '$1');
			if (!key.includes('${')) used.add(key);
		}
	}
	return used;
}
