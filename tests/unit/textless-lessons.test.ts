// Bundled podcasts with no transcript: a fallback description, noindex (LessonPage), and no sitemap entry.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseLesson } from '../../src/lib/domain/lesson';
import { fallbackDescription, hasLessonText, toLessonView } from '../../src/lib/domain/lesson-view';
import { catalogFileName } from '../../src/lib/catalog-path';

const podcast = parseLesson({ title: 'Bonjour tout le monde', language: 'fr', type: 'audio', seriesTitle: 'Café Français', videoUrl: 'https://x.test/a.mp3' }, 'pod_none');
const texted = parseLesson({ title: 'Hola', language: 'es', content: 'Hola amigo. Que tal?' }, 'story_1');

describe('lessons without text', () => {
	it('get a description from title and series, and are detected as textless', () => {
		const v = toLessonView(podcast);
		expect(v.chunks).toEqual([]);
		expect(v.description).toBe('Listen to "Bonjour tout le monde", from the series Café Français, a language lesson on Fluly.');
		expect(fallbackDescription({ title: 'T', seriesTitle: null, type: 'video' })).toBe('Watch "T", a language lesson on Fluly.');
		expect(hasLessonText(podcast)).toBe(false);
		expect(hasLessonText(texted)).toBe(true);
		expect(toLessonView(texted).description).toBe('Hola amigo. Que tal?');
	});
});

describe('sitemap ids', () => {
	let dir = '';
	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), 'fluly-cat-'));
		mkdirSync(join(dir, 'lessons'));
		writeFileSync(join(dir, 'index.json'), JSON.stringify({ ids: ['story_1', 'pod_none'] }));
		writeFileSync(join(dir, 'lessons', catalogFileName('story_1')), JSON.stringify(texted));
		writeFileSync(join(dir, 'lessons', catalogFileName('pod_none')), JSON.stringify(podcast));
		process.env.CATALOG_DIR = dir;
	});
	afterAll(() => {
		delete process.env.CATALOG_DIR;
		rmSync(dir, { recursive: true, force: true });
	});
	it('list only lessons with text; every bundled lesson is still prerendered', async () => {
		const c = await import('../../src/lib/server/catalog');
		expect(c.getCatalogIds()).toEqual(['story_1', 'pod_none']);
		expect(c.getIndexableCatalogIds()).toEqual(['story_1']);
	});
});
