import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCatalog } from '../../scripts/lib/catalog-builder';
import { decodeFields } from '../../scripts/lib/firestore-rest';
import { foldSnapshot, mergeSystemData } from '../../scripts/lib/firestore-fold';
import { slimDoc, writeSnapshot, readSnapshot, type SnapshotRecord } from '../../scripts/lib/firestore-snapshot';
import { sectionOf, type CardManifest, type LessonCard } from '../../src/lib/domain/card';
import { mapCatalogLesson } from '../../src/lib/domain/lesson';

const doc = (id: string, extra: Record<string, unknown> = {}) => ({
	id, title: `T ${id}`, language: 'fr', userId: 'system_native', type: 'video', videoUrl: 'https://example.com/v.mp4', difficulty: 'A1', genre: 'drama',
	createdAt: '2026-01-01T00:00:00.000Z', metadata: {}, content: 'Bonjour le monde.', ...extra
});
const rec = (d: Record<string, unknown>, f?: [number, string]): { language: string; record: SnapshotRecord } => ({ language: String(d.language ?? 'fr'), record: { d: slimDoc(d), ...(f ? { f } : {}) } });

describe('Firestore REST decoding', () => {
	it('decodes typed values like the browser reader, timestamps as seconds and nanoseconds', () => {
		expect(
			decodeFields({
				a: { stringValue: 'x' }, b: { integerValue: '7' }, c: { booleanValue: true }, d: { nullValue: null },
				e: { arrayValue: { values: [{ stringValue: 'p' }] } }, f: { arrayValue: {} }, g: { mapValue: { fields: { k: { doubleValue: 1.5 } } } },
				h: { timestampValue: '2026-05-13T17:39:02.538849Z' }
			})
		).toEqual({ a: 'x', b: 7, c: true, d: null, e: ['p'], f: [], g: { k: 1.5 }, h: { seconds: 1778693942, nanoseconds: 538849000 } });
	});
});

describe('snapshot files', () => {
	it('keeps only card fields and round-trips through the language files', () => {
		const slim = slimDoc(doc('a', { transcript: [{ text: 'x' }], sentences: ['x'], title_lower: 'x', views: 4 }));
		expect(Object.keys(slim)).not.toContain('content');
		expect(Object.keys(slim)).not.toContain('transcript');
		expect(Object.keys(slim)).not.toContain('views');
		const dir = mkdtempSync(join(tmpdir(), 'fluly-snap-'));
		writeSnapshot(dir, new Map([['fr', [{ d: slimDoc(doc('b')) }, { d: slimDoc(doc('a')), f: [2, 'bonjour 1 monde 1'] }]]]));
		writeFileSync(join(dir, '_synced.json'), '{}');
		const read = readSnapshot(dir);
		expect(read.map((r) => r.record.d.id)).toEqual(['a', 'b']);
		expect(read[0].record.f).toEqual([2, 'bonjour 1 monde 1']);
		expect(readSnapshot(join(dir, 'missing'))).toEqual([]);
		rmSync(dir, { recursive: true, force: true });
	});
});

describe('merge and precedence (LessonRepository._processMerge, mergeSystemData)', () => {
	const bundled = () => new Map([['b1', mapCatalogLesson({ ...doc('b1', { userId: 'system', type: 'text', title: 'Old', createdAt: '2020-01-01T00:00:00.000Z' }), sentences: ['Salut.'] }, 'fr', 'system')!]]);

	it('a bundled id keeps its id, owner, date, type and text and takes the Firestore metadata', () => {
		const map = bundled();
		const out = foldSnapshot([rec(doc('b1', { userId: 'system_course', title: 'New', difficulty: 'B2', genre: 'science', seriesId: 'S', seriesTitle: 'Series', seriesIndex: 3, type: 'video', createdAt: '2026-02-02T00:00:00.000Z' }))], map);
		const l = map.get('b1')!;
		expect(out.merged).toEqual(['b1']);
		expect(out.remote.size).toBe(0);
		expect(l).toMatchObject({ userId: 'system', type: 'text', createdAt: '2020-01-01T00:00:00.000Z', sentences: ['Salut.'], title: 'New', difficulty: 'B2', genre: 'science', seriesId: 'S', seriesIndex: 3 });
	});

	it('a null Firestore image, video or series keeps the bundled value', () => {
		const b = mapCatalogLesson(doc('x', { imageUrl: 'https://i/x.jpg', seriesId: 'S', seriesTitle: 'T', seriesIndex: 2 }), 'fr', 'system_native')!;
		const merged = mergeSystemData(b, mapCatalogLesson(doc('x', { videoUrl: null }), 'fr', 'system_native')!);
		expect(merged).toMatchObject({ imageUrl: 'https://i/x.jpg', videoUrl: b.videoUrl, seriesId: 'S', seriesTitle: 'T', seriesIndex: 2 });
	});

	it('any other id is a new lesson owned by its Firestore userId; the first record of an id wins', () => {
		const out = foldSnapshot([rec(doc('n1', { userId: 'system_librivox', type: 'audio' }), [3, 'a 1']), rec(doc('n1', { title: 'dup' })), rec(doc('n2', { language: 'ilo' }))], new Map());
		expect([...out.remote.keys()]).toEqual(['n1', 'n2']);
		expect(out.remote.get('n1')).toMatchObject({ owner: 'system_librivox', freq: [3, 'a 1'] });
		expect(out.remote.get('n1')!.lesson.title).toBe('T n1');
		expect(out.remote.get('n2')!.lesson.language).toBe('ilo');
	});

	it('generated lessons become one card per level for the newest lesson, and the others are that series\' episodes', () => {
		const g = (id: string, level: string, createdAt: string) => rec(doc(id, { userId: 'system_generated', type: 'text', difficulty: level, createdAt, language: 'ilo' }));
		const out = foldSnapshot([g('g1', 'A1', '2026-01-01T00:00:00.000Z'), g('g2', 'A1', '2026-03-01T00:00:00.000Z'), g('g3', 'A2', '2026-02-01T00:00:00.000Z'), g('g4', 'B1', '2026-02-01T00:00:00.000Z')], new Map());
		expect([...out.remote.keys()].sort()).toEqual(['g2', 'g3']);
		expect(out.remote.get('g2')!.lesson).toMatchObject({ seriesId: 'system_generated_A1', seriesTitle: 'Guided Lessons · A1' });
		expect(out.generatedSeries.get('ilo/system_generated_A1')!.map((l) => l.id)).toEqual(['g2', 'g1']);
		expect(out.generatedSeries.has('ilo/system_generated_B1')).toBe(false);
	});
});

describe('Home sections of the Firestore owners', () => {
	const c = (owner: string) => ({ owner }) as LessonCard;
	it('mirrors the Flutter buckets', () => {
		expect(['system_generated', 'system', 'system_course'].map((o) => sectionOf(c(o)))).toEqual(['guided', 'guided', 'guided']);
		expect(['system_librivox', 'system_audiobook', 'system_podcast'].map((o) => sectionOf(c(o)))).toEqual(['audio', 'audio', 'audio']);
		expect(['system_gutenberg', 'system_beginner'].map((o) => sectionOf(c(o)))).toEqual(['stories', 'stories']);
		expect(sectionOf(c('system_native'))).toBe('native');
	});
});

describe('catalog build with a Firestore snapshot', () => {
	let root = '';
	const read = <T>(...p: string[]) => JSON.parse(readFileSync(join(root, ...p), 'utf8')) as T;
	beforeAll(() => {
		root = mkdtempSync(join(tmpdir(), 'fluly-fs-'));
		mkdirSync(join(root, 'assets/native_videos'), { recursive: true });
		mkdirSync(join(root, 'books'), { recursive: true });
		writeFileSync(join(root, 'assets/native_videos/trending_fr.json'), JSON.stringify([doc('b1', { seriesId: 'S', seriesTitle: 'Show', seriesIndex: 1 })]));
		writeSnapshot(
			join(root, 'snap'),
			new Map<string, SnapshotRecord[]>([
				['fr', [rec(doc('f1', { seriesId: 'S', seriesTitle: 'Show', seriesIndex: 2 }), [2, 'bonjour 1 monde 1']).record, rec(doc('f2', { userId: 'system_librivox', type: 'audio', videoUrl: 'https://example.com/a.mp3' })).record]],
				['ilo', [rec(doc('g1', { userId: 'system_generated', type: 'text', videoUrl: null, difficulty: 'A1', language: 'ilo' })).record, rec(doc('g2', { userId: 'system_generated', type: 'text', videoUrl: null, difficulty: 'A1', language: 'ilo', createdAt: '2026-06-01T00:00:00.000Z' })).record]]
			])
		);
		buildCatalog({ assetsDir: join(root, 'assets'), storybooksDir: join(root, 'books'), outDir: join(root, 'out'), cardsDir: join(root, 'cards'), seriesDir: join(root, 'series'), snapshotDir: join(root, 'snap') });
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	it('lists them in the cards, sections, all.json and all-words.json of their language, next to the bundled ones', () => {
		const all = read<LessonCard[]>('cards', 'fr', 'all.json');
		expect(all.map((c) => c.id).sort()).toEqual(['b1', 'f1', 'f2']);
		expect(read<CardManifest>('cards', 'fr', 'manifest.json').sections).toMatchObject({ native: { count: 2 }, audio: { count: 1 } });
		expect(read<LessonCard[]>('cards', 'fr', 'audio', 'head.json').map((c) => c.id)).toEqual(['f2']);
		const words = read<Record<string, unknown>>('cards', 'fr', 'all-words.json');
		expect(words.f1).toEqual([2, 'bonjour 1 monde 1']);
		expect(words.f2).toBeUndefined();
		expect(words.b1).toBeDefined();
	});

	it('gives a language with no bundled lessons its Guided Lessons card, and the level series file', () => {
		expect(read<LessonCard[]>('cards', 'ilo', 'all.json').map((c) => [c.id, c.owner, c.seriesId])).toEqual([['g2', 'system_generated', 'system_generated_A1']]);
		expect(read<CardManifest>('cards', 'ilo', 'manifest.json').sections).toEqual({ guided: { count: 1, pages: 1 } });
		expect(read<LessonCard[]>('series', 'ilo', 'system_generated_A1.json').map((c) => c.id)).toEqual(['g2', 'g1']);
	});

	it('joins Firestore episodes to the bundled ones of a series', () => {
		expect(read<LessonCard[]>('series', 'fr', 'S.json').map((c) => c.id)).toEqual(['b1', 'f1']);
	});

	it('adds no lesson page, lesson file, copy source, word list or sitemap entry for them', () => {
		const ids = read<{ ids: string[] }>('out', 'index.json').ids;
		expect(ids).toEqual(['b1']);
		expect(existsSync(join(root, 'out', 'lessons', 'f1.json'))).toBe(false);
		expect(existsSync(join(root, 'cards', 'fr', 'words', 'f1.json'))).toBe(false);
		expect(existsSync(join(root, 'cards', 'fr', 'words', 'b1.json'))).toBe(true);
	});

	it('builds the same catalog without a snapshot', () => {
		const out = buildCatalog({ assetsDir: join(root, 'assets'), storybooksDir: join(root, 'books'), outDir: null, cardsDir: join(root, 'cards2'), snapshotDir: join(root, 'none') });
		expect(out.ids).toEqual(['b1']);
		expect(existsSync(join(root, 'cards2', 'ilo'))).toBe(false);
	});
});
