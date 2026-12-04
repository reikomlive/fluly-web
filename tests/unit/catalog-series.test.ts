import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCatalog } from '../../scripts/lib/catalog-builder';
import type { LessonCard } from '../../src/lib/domain/card';
import type { LessonView } from '../../src/lib/domain/lesson-view';
import { mapCatalogLesson } from '../../src/lib/domain/lesson';
import { toLessonView } from '../../src/lib/domain/lesson-view';

const ep = (id: string, extra: Record<string, unknown> = {}) => ({
	id, title: `T ${id}`, language: 'fr', userId: 'system_native', type: 'video', videoUrl: 'https://example.com/v.mp4', content: 'Bonjour le monde.',
	sentences: ['Bonjour le monde.'], transcript: [], difficulty: 'A1', genre: 'drama', createdAt: '2025-12-14T23:39:05.249805', ...extra
});
const s1 = (i: number) => ({ seriesId: 'PL-s1', seriesTitle: 'Groom', seriesIndex: i });

describe('series files of the catalog build', () => {
	let root = '';
	const read = <T>(...p: string[]) => JSON.parse(readFileSync(join(root, ...p), 'utf8')) as T;
	beforeAll(() => {
		root = mkdtempSync(join(tmpdir(), 'fluly-series-'));
		mkdirSync(join(root, 'assets/native_videos'), { recursive: true });
		mkdirSync(join(root, 'books'), { recursive: true });
		writeFileSync(
			join(root, 'assets/native_videos/trending_fr.json'),
			JSON.stringify([
				ep('g3', s1(3)), ep('g1', s1(1)), ep('g2', s1(2)), ep('g1', s1(9)), // a repeated id: the first wins
				ep('s2a', { seriesId: 'PL-s2', seriesTitle: 'Groom 2', seriesIndex: 1 }), ep('s2b', { seriesId: 'PL-s2', seriesTitle: 'Groom 2', seriesIndex: 2 }),
				ep('alone', { seriesId: 'PL-one', seriesTitle: 'Solo', seriesIndex: 1 }),
				ep('ai1', { seriesId: 'ai_generated_x', seriesIndex: 1 }), ep('ai2', { seriesId: 'ai_generated_x', seriesIndex: 2 }),
				ep('plain')
			])
		);
		buildCatalog({ assetsDir: join(root, 'assets'), storybooksDir: join(root, 'books'), outDir: join(root, 'out'), cardsDir: join(root, 'cards'), seriesDir: join(root, 'series') });
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	it('writes one file per series with two or more episodes, ordered by seriesIndex, as cards', () => {
		const cards = read<LessonCard[]>('series', 'fr', 'PL-s1.json');
		expect(cards.map((c) => c.id)).toEqual(['g1', 'g2', 'g3']);
		expect(cards.every((c) => c.seriesId === 'PL-s1' && c.seriesTitle === 'Groom' && c.title.startsWith('T '))).toBe(true);
		expect(read<LessonCard[]>('series', 'fr', 'PL-s2.json').map((c) => c.id)).toEqual(['s2a', 's2b']);
	});

	it('skips a lone episode and generated series', () => {
		expect(readdirSync(join(root, 'series', 'fr')).sort()).toEqual(['PL-s1.json', 'PL-s2.json']);
		expect(existsSync(join(root, 'series', 'fr', 'ai_generated_x.json'))).toBe(false);
	});

	it('the lesson data carries seriesId, seriesTitle and seriesIndex (and nothing for a lesson with no series)', () => {
		const v = read<LessonView & { seriesId?: string }>('out', 'lessons', 'g2.json');
		expect([v.seriesId, v.seriesTitle, v.seriesIndex]).toEqual(['PL-s1', 'Groom', 2]);
		const lesson = mapCatalogLesson(ep('g2', s1(2)), 'fr', 'system_native')!;
		expect(toLessonView(lesson)).toMatchObject({ seriesId: 'PL-s1', seriesIndex: 2 });
		const plain = toLessonView(mapCatalogLesson(ep('plain'), 'fr', 'system_native')!);
		expect('seriesId' in plain || 'seriesIndex' in plain).toBe(false);
	});
});
