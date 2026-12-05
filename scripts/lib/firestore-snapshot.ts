// The committed snapshot of the Firestore lessons the Flutter app lists but the bundled assets lack (data/firestore-lessons/<lang>.json),
// written by scripts/sync-firestore-lessons.ts and folded into the card outputs by scripts/lib/catalog-builder.ts.
//
// A snapshot record is the CARD-level part of a lesson: no content, sentences or transcript (those are 330 MB for 8.7k lessons; the
// lesson page reads them from Firestore when it opens, the way it already does for every lesson that is not bundled). `freq` is the
// word count of the full text, computed at sync time, because the recommender's vocabulary coverage needs it and the text is not kept.
// `p` is the short preview of a text lesson's text (the text card's preview line), for the same reason.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Collections and owners the Flutter app reads (HybridLessonService.loadAllSystemFromFirestore, fetchAudioLessons, fetchAILessons). */
export const SYSTEM_OWNERS = ['system', 'system_native', 'system_course', 'system_podcast', 'system_librivox', 'system_audiobook', 'system_gutenberg', 'system_beginner'] as const;
export const GENERATED_OWNER = 'system_generated';

/** Fields a card (and the Home sections) need; everything else of the document stays in Firestore. */
const KEPT = [
	'id', 'userId', 'title', 'language', 'type', 'imageUrl', 'difficulty', 'genre', 'seriesId', 'seriesTitle', 'seriesIndex', 'tags',
	'createdAt', 'metadata', 'videoUrl', 'audioUrl', 'source', 'originality', 'isPublic', 'isPublished'
] as const;

export interface SnapshotRecord {
	/** The document without its text. */
	d: Record<string, unknown>;
	/** [token count, "word count word count ..."] of the full text (catalog-builder wordFrequencies); absent without text. */
	f?: [number, string];
	/** The start of the text of a text card (previewOf, about 140 characters), stored at sync time because the text is not kept; absent for other lessons. */
	p?: string;
}

export function slimDoc(doc: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const k of KEPT) if (doc[k] !== undefined) out[k] = doc[k];
	return out;
}

const file = (dir: string, lang: string) => join(dir, `${encodeURIComponent(lang)}.json`);

export function writeSnapshot(dir: string, byLanguage: Map<string, SnapshotRecord[]>): void {
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	for (const [lang, records] of [...byLanguage].sort(([a], [b]) => (a < b ? -1 : 1))) {
		records.sort((a, b) => (String(a.d.id) < String(b.d.id) ? -1 : 1)); // stable diffs between syncs
		writeFileSync(file(dir, lang), JSON.stringify(records));
	}
}

/** Every snapshot record, or [] when no snapshot has been synced (the catalog then holds only the bundled lessons). */
export function readSnapshot(dir: string | null | undefined): Array<{ language: string; record: SnapshotRecord }> {
	if (!dir || !existsSync(dir)) return [];
	const out: Array<{ language: string; record: SnapshotRecord }> = [];
	for (const name of readdirSync(dir).filter((n) => n.endsWith('.json') && !n.startsWith('_')).sort()) {
		const language = decodeURIComponent(name.slice(0, -'.json'.length));
		for (const record of JSON.parse(readFileSync(join(dir, name), 'utf8')) as SnapshotRecord[]) out.push({ language, record });
	}
	return out;
}
