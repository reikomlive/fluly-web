// Folds the Firestore snapshot into the bundled catalog the way the Flutter app merges them (LessonRepository._processMerge):
//  - an id that is bundled stays the bundled lesson (its id, owner, createdAt, type, language and text) and takes the Firestore
//    document's metadata (LessonModel.mergeSystemData: title, image, video, series, level, genre, originality, tags, source, metadata);
//  - any other id is a new lesson, owned by its Firestore userId;
//  - generated lessons are not listed one by one: the Guided section shows one card per level (A1, A2) that stands for the series
//    `system_generated_<level>` (guided_courses_section.dart), the newest lesson of the level, and the rest are that series' episodes.
import { mapCatalogLesson, type Lesson } from '../../src/lib/domain/lesson';
import { readSnapshot, GENERATED_OWNER, type SnapshotRecord } from './firestore-snapshot';

export interface RemoteEntry {
	lesson: Lesson;
	owner: string;
	/** Word counts of the full text, from the snapshot. */
	freq?: [number, string];
	/** The snapshot's stored preview of the text (toCard's `preview`). */
	preview?: string;
}

export interface FoldResult {
	/** Lessons that are not bundled: cards only, the lesson page reads their text from Firestore. */
	remote: Map<string, RemoteEntry>;
	/** `<language>/<series id>` to the episodes of a generated-lesson series, newest first. */
	generatedSeries: Map<string, Lesson[]>;
	/** Lesson id to the snapshot's stored text preview, of the generated lessons (the series episodes are cards too). */
	previews: Map<string, string>;
	/** Ids of bundled lessons that took the Firestore metadata. */
	merged: string[];
}

export const GENERATED_LEVELS = ['A1', 'A2'] as const;

/** LessonModel.mergeSystemData on the fields a card shows; a null Firestore value keeps the bundled one (copyWith). */
export function mergeSystemData(bundled: Lesson, system: Lesson): Lesson {
	return {
		...bundled,
		title: system.title,
		imageUrl: system.imageUrl ?? bundled.imageUrl,
		videoUrl: system.videoUrl ?? bundled.videoUrl,
		seriesId: system.seriesId ?? bundled.seriesId,
		seriesTitle: system.seriesTitle ?? bundled.seriesTitle,
		seriesIndex: system.seriesIndex ?? bundled.seriesIndex,
		difficulty: system.difficulty,
		genre: system.genre,
		originality: system.originality,
		tags: system.tags,
		source: system.source,
		metadata: system.metadata,
		isPublished: system.isPublished
	};
}

const time = (l: Lesson) => (l.createdAt ? Date.parse(l.createdAt) || 0 : 0);

/** `bundled` is changed in place for the merged ids. */
export function foldSnapshot(records: Array<{ language: string; record: SnapshotRecord }>, bundled: Map<string, Lesson>): FoldResult {
	const remote = new Map<string, RemoteEntry>();
	const merged: string[] = [];
	const generated = new Map<string, Lesson[]>(); // `<language>/<level>`
	const previews = new Map<string, string>();
	for (const { language, record } of records) {
		const owner = typeof record.d.userId === 'string' && record.d.userId !== '' ? record.d.userId : 'system';
		const lesson = mapCatalogLesson(record.d, language, owner);
		if (!lesson) continue;
		const existing = bundled.get(lesson.id);
		if (existing) {
			bundled.set(lesson.id, mergeSystemData(existing, lesson));
			merged.push(lesson.id);
		} else if (owner === GENERATED_OWNER) {
			const key = `${lesson.language.toLowerCase()}/${lesson.difficulty}`;
			if (!generated.has(key)) generated.set(key, []);
			generated.get(key)!.push(lesson);
			if (record.p) previews.set(lesson.id, record.p);
		} else if (!remote.has(lesson.id)) {
			remote.set(lesson.id, { lesson, owner, freq: record.f, preview: record.p });
		}
	}
	const generatedSeries = new Map<string, Lesson[]>();
	for (const [key, lessons] of generated) {
		const [language, level] = [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)];
		if (!(GENERATED_LEVELS as readonly string[]).includes(level)) continue;
		const seriesId = `system_generated_${level}`;
		const seriesTitle = `Guided Lessons · ${level}`;
		const episodes = lessons
			.sort((a, b) => time(b) - time(a) || (a.id < b.id ? -1 : 1)) // the app's query: createdAt descending
			.map((l, i) => ({ ...l, seriesId, seriesTitle, seriesIndex: i + 1 }));
		generatedSeries.set(`${language}/${seriesId}`, episodes);
		if (!remote.has(episodes[0].id)) remote.set(episodes[0].id, { lesson: episodes[0], owner: GENERATED_OWNER, preview: previews.get(episodes[0].id) });
	}
	return { remote, generatedSeries, previews, merged };
}

export { readSnapshot, mapCatalogLesson };
