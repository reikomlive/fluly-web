import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LessonCard } from '../../src/lib/domain/card';
import type { Lesson } from '../../src/lib/domain/lesson';
import { mapCatalogLesson } from '../../src/lib/domain/lesson';
import { toLessonView } from '../../src/lib/domain/lesson-view';
import { isSeriesText } from '../../src/lib/domain/series';

const files = vi.hoisted(() => ({ series: {} as Record<string, unknown[]>, pool: [] as unknown[] }));
vi.mock('../../src/lib/features/home/catalog-client', () => ({
	loadSeriesEpisodes: async (_l: string, id: string) => files.series[id] ?? [],
	loadPool: async () => files.pool
}));

const card = (id: string, extra: Partial<LessonCard> = {}): LessonCard => ({
	id, title: `T ${id}`, language: 'en', type: 'text', owner: 'system_generated', imageUrl: null, difficulty: 'A1', genre: 'general', seriesId: null, seriesTitle: null,
	seriesIndex: null, tags: [], durationSeconds: null, createdAt: null, createdAtKind: 'missing', mediaKind: 'none', ...extra
} as LessonCard);
const guided = (id: string, i: number) => card(id, { seriesId: 'system_generated_A1', seriesTitle: 'Guided Lessons · A1', seriesIndex: i });

describe('a generated Guided Lesson is stamped with its level series (guided_courses_section.dart)', () => {
	const raw = (extra: Record<string, unknown> = {}) => mapCatalogLesson({ id: 'g1', title: 'G', language: 'en', type: 'text', content: 'Hello world.', difficulty: 'A2', userId: 'system_generated', ...extra }, 'en', 'system_generated') as Lesson;
	it('adds seriesId system_generated_<level> and "Guided Lessons · <level>"', () => {
		const v = toLessonView(raw());
		expect(v.seriesId).toBe('system_generated_A2');
		expect(v.seriesTitle).toBe('Guided Lessons · A2');
	});
	it('keeps a series the lesson already has, and leaves other owners alone', () => {
		expect(toLessonView(raw({ seriesId: 'own', seriesTitle: 'Own' })).seriesId).toBe('own');
		expect(toLessonView(raw({ userId: 'someone' }) as unknown as Lesson).seriesId).toBeUndefined();
	});
});

describe('which text cards open their series', () => {
	it('a text card with a real series does; none, ai_generated_ and Tatoeba do not; a video is not text', () => {
		expect(isSeriesText(guided('a', 1), true)).toBe(true);
		expect(isSeriesText(card('b'), true)).toBe(false);
		expect(isSeriesText(card('c', { seriesId: 'ai_generated_1' }), true)).toBe(false);
		expect(isSeriesText(guided('d', 1), false)).toBe(false);
		expect(isSeriesText(card('tatoeba_fr_beginner_part1', { genre: 'sentence_practice', seriesId: 'tatoeba_x' }), true)).toBe(false);
	});
});

describe('the reader list of a text lesson of a series', () => {
	beforeEach(() => {
		files.series = {};
		files.pool = [];
		vi.resetModules();
	});
	const resolve = async (lessonId: string, seriesId: string | undefined) => {
		const { resolveListContext } = await import('../../src/lib/features/reader/list-context');
		return resolveListContext({ lessonId, lang: 'en', ref: null, isVideo: false, seriesId, fallbackTitle: () => 'Series' });
	};
	it('lists the level’s lessons in the series file order, titled by the series', async () => {
		files.series.system_generated_A1 = [guided('x1', 1), guided('x2', 2), guided('x3', 3)];
		const ctx = await resolve('x2', 'system_generated_A1');
		expect(ctx?.kind).toBe('series');
		expect(ctx?.title).toBe('Guided Lessons · A1');
		expect(ctx?.items.map((c) => c.id)).toEqual(['x1', 'x2', 'x3']);
		expect(ctx?.hrefOf('x3')).toBe('/lesson/x3');
	});
	it('groups by level: the A2 series never lists A1 lessons', async () => {
		files.series.system_generated_A1 = [guided('x1', 1), guided('x2', 2)];
		files.series.system_generated_A2 = [card('y1', { seriesId: 'system_generated_A2', seriesIndex: 1 }), card('y2', { seriesId: 'system_generated_A2', seriesIndex: 2 })];
		expect((await resolve('y2', 'system_generated_A2'))?.items.map((c) => c.id)).toEqual(['y1', 'y2']);
	});
	it('a series of one lesson, a lesson that is not in its series, or no series gives no list', async () => {
		files.series.solo = [card('s1', { seriesId: 'solo' })];
		expect(await resolve('s1', 'solo')).toBeNull();
		files.series.system_generated_A1 = [guided('x1', 1), guided('x2', 2)];
		expect(await resolve('other', 'system_generated_A1')).toBeNull();
		expect(await resolve('plain', undefined)).toBeNull();
	});
	it('a series with no file is built from the pool’s cards, in index order', async () => {
		files.pool = [card('b2', { seriesId: 'book', seriesTitle: 'Book', seriesIndex: 2 }), card('b1', { seriesId: 'book', seriesTitle: 'Book', seriesIndex: 1 })];
		expect((await resolve('b2', 'book'))?.items.map((c) => c.id)).toEqual(['b1', 'b2']);
	});
});
