// Build-time lesson catalog reader (see scripts/build-catalog.ts). Reusable by any route, for example a
// future blog `<LessonCard id>` that must fail the build on an unknown lesson id.
// Server only: lives under $lib/server, so SvelteKit never bundles it for the browser.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalogFileName } from '../catalog-path';
import type { Lesson } from '../domain/lesson';
import { hasLessonText } from '../domain/lesson-view';

const dir = () => process.env.CATALOG_DIR ?? join(process.cwd(), '.catalog');

let ids: string[] | null = null;
let idSet: Set<string> | null = null;

function load(): void {
	const file = join(dir(), 'index.json');
	if (!existsSync(file)) {
		throw new Error(`Lesson catalog missing at ${file}. Run "npm run catalog" first.`);
	}
	ids = (JSON.parse(readFileSync(file, 'utf8')) as { ids: string[] }).ids;
	idSet = new Set(ids);
}

/** Every bundled lesson id (the prerender entries). */
export function getCatalogIds(): readonly string[] {
	if (!ids) load();
	return ids as string[];
}

export function hasCatalogLesson(id: string): boolean {
	if (!idSet) load();
	return (idSet as Set<string>).has(id);
}

export function getCatalogLesson(id: string): Lesson | null {
	if (!hasCatalogLesson(id)) return null;
	return JSON.parse(readFileSync(join(dir(), 'lessons', catalogFileName(id)), 'utf8')) as Lesson;
}

let indexable: string[] | null = null;
/** Bundled lessons with text on the page: what the sitemap lists. Lessons without any (some podcasts) are noindex and left out. */
export function getIndexableCatalogIds(): readonly string[] {
	indexable ??= getCatalogIds().filter((id) => {
		const l = getCatalogLesson(id);
		return l !== null && hasLessonText(l);
	});
	return indexable;
}
