// Port of LessonModel.fromMap (packages/shared_models/lib/src/lesson/lesson_model.dart:132-226)
// and HybridLessonService._mapJsonToLesson (hybrid_lesson_service.dart:527-557).
import { canonicalLessonLanguage, getSentenceSplitter } from './language';
import { type TranscriptLine, parseTranscript } from './transcript';
import { getYouTubeThumbnail, normalizeYouTubeThumbnail } from './youtube';

export type CreatedAtKind = 'timestamp' | 'string' | 'missing';

export interface Lesson {
	id: string;
	userId: string;
	title: string;
	language: string;
	content: string;
	sentences: string[];
	transcript: TranscriptLine[];
	tags: string[];
	/** ISO 8601 UTC, or null when missing/unparseable (Flutter substitutes "now"; we stay deterministic). */
	createdAt: string | null;
	/** Raw kind: Firestore orders strings and Timestamps separately, cursors must use the same kind. */
	createdAtKind: CreatedAtKind;
	progress: number;
	imageUrl: string | null;
	isFavorite: boolean;
	type: string;
	originality: string;
	difficulty: string;
	genre: string;
	source: string;
	originalAuthorId: string | null;
	isPublic: boolean;
	isPublished: boolean;
	likes: number;
	views: number;
	commentCount: number;
	metadata: Record<string, unknown>;
	seriesId: string | null;
	seriesTitle: string | null;
	seriesIndex: number | null;
	videoUrl: string | null;
	subtitleUrl: string | null;
	isLocal: boolean;
}

/** Firestore Timestamp, duck typed (client SDK Timestamp and REST-decoded value both fit). */
export interface TimestampLike {
	seconds: number;
	nanoseconds: number;
}

export function isTimestampLike(v: unknown): v is TimestampLike {
	if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
	const o = v as Record<string, unknown>;
	const keys = Object.keys(o);
	return (
		keys.length === 2 && typeof o.seconds === 'number' && typeof o.nanoseconds === 'number'
	);
}

export function timestampToIso(t: TimestampLike): string {
	return new Date(t.seconds * 1000 + Math.floor(t.nanoseconds / 1e6)).toISOString();
}

type Raw = Record<string, unknown>;

function isRecord(v: unknown): v is Raw {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Dart `value?.toString()`. */
export function dartString(v: unknown): string | null {
	if (v === null || v === undefined) return null;
	if (typeof v === 'string') return v;
	if (typeof v === 'object') return JSON.stringify(v);
	return String(v);
}

/** Dart `int.tryParse(x.toString())`. */
export function dartIntParse(v: unknown): number | null {
	const s = dartString(v);
	if (s === null) return null;
	if (/^[+-]?\d+$/.test(s)) return Number(s);
	if (/^[+-]?0[xX][0-9a-fA-F]+$/.test(s)) return Number(s.replace(/^\+/, ''));
	return null;
}

export function dartInt(v: unknown, fallback: number): number {
	if (typeof v === 'number' && Number.isInteger(v)) return v;
	return dartIntParse(v) ?? fallback;
}

/** `_parseDurationSeconds` in lesson_model.dart. */
export function parseDurationSeconds(raw: unknown): number {
	if (typeof raw === 'number') return Math.round(raw);
	const value = (dartString(raw) ?? '').trim();
	if (value === '') return 0;
	if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(value)) return Math.round(Number(value));
	const parts = value.split(':').map((p) => (/^[+-]?\d+$/.test(p) ? Number(p) : null));
	if (parts.length === 0 || parts.some((p) => p === null)) return 0;
	let seconds = 0;
	for (const p of parts) seconds = seconds * 60 + (p as number);
	return seconds;
}

function stringList(v: unknown): string[] {
	return Array.isArray(v) ? v.map((e) => dartString(e) ?? 'null') : [];
}

function parseCreatedAt(raw: unknown): { iso: string | null; kind: CreatedAtKind } {
	if (isTimestampLike(raw)) return { iso: timestampToIso(raw), kind: 'timestamp' };
	if (typeof raw === 'string') {
		const t = Date.parse(raw);
		return { iso: Number.isNaN(t) ? null : new Date(t).toISOString(), kind: 'string' };
	}
	return { iso: null, kind: 'missing' };
}

/** LessonModel.fromMap with Flutter's defaults. `map` may be any JSON-ish value. */
export function parseLesson(map: unknown, docId: string): Lesson {
	const m: Raw = isRecord(map) ? map : {};
	const created = parseCreatedAt(m.createdAt);

	const metadata: Record<string, unknown> = isRecord(m.metadata) ? { ...m.metadata } : {};
	if (!('durationSeconds' in metadata)) {
		const legacy = parseDurationSeconds(m.durationSeconds ?? m.duration);
		if (legacy > 0) metadata.durationSeconds = legacy;
	}

	return {
		id: docId === '' ? (dartString(m.id) ?? '') : docId,
		userId: dartString(m.userId) ?? '',
		title: dartString(m.title) ?? 'Untitled',
		language: dartString(m.language) ?? 'en',
		content: dartString(m.content) ?? '',
		sentences: stringList(m.sentences),
		transcript: parseTranscript(m.transcript),
		tags: stringList(m.tags),
		createdAt: created.iso,
		createdAtKind: created.kind,
		progress: dartIntParse(m.progress ?? '0') ?? 0,
		imageUrl: dartString(m.imageUrl),
		isFavorite: m.isFavorite === true,
		type: dartString(m.type) ?? 'text',
		originality: dartString(m.originality) ?? 'original',
		difficulty: dartString(m.difficulty) ?? 'intermediate',
		genre: dartString(m.genre) ?? 'general',
		source: dartString(m.source) ?? 'system',
		originalAuthorId: dartString(m.originalAuthorId),
		isPublic: m.isPublic === true,
		isPublished: m.isPublished === true,
		likes: dartIntParse(m.likes ?? '0') ?? 0,
		views: dartIntParse(m.views ?? '0') ?? 0,
		commentCount: dartIntParse(m.commentCount ?? '0') ?? 0,
		metadata,
		seriesId: dartString(m.seriesId),
		seriesTitle: dartString(m.seriesTitle),
		seriesIndex: m.seriesIndex !== undefined && m.seriesIndex !== null ? dartIntParse(m.seriesIndex) : null,
		videoUrl: dartString(m.videoUrl),
		subtitleUrl: dartString(m.subtitleUrl),
		isLocal: m.isLocal === true
	};
}

/**
 * LessonModel.toMap (lesson_model.dart:231): every field Flutter writes for a lesson, in its order. The caller sets what a copy changes
 * (id, userId, originalAuthorId, createdAt, isFavorite, isPublic, progress, isLocal).
 */
export function lessonToMap(l: Lesson): Record<string, unknown> {
	return {
		id: l.id, userId: l.userId, title: l.title, language: l.language, content: l.content, sentences: l.sentences,
		transcript: l.transcript.map((t) => ({ text: t.text, start: t.start, end: t.end })),
		createdAt: l.createdAt ?? new Date().toISOString(), progress: l.progress, imageUrl: l.imageUrl, isFavorite: l.isFavorite,
		type: l.type, originality: l.originality, difficulty: l.difficulty, genre: l.genre, source: l.source, originalAuthorId: l.originalAuthorId,
		isPublic: l.isPublic, isPublished: l.isPublished, tags: l.tags, likes: l.likes, views: l.views, commentCount: l.commentCount,
		metadata: l.metadata, seriesId: l.seriesId, seriesTitle: l.seriesTitle, seriesIndex: l.seriesIndex, videoUrl: l.videoUrl,
		subtitleUrl: l.subtitleUrl, isLocal: l.isLocal
	};
}

/**
 * `_mapJsonToLesson`: bundled catalog JSON to Lesson. `audioUrl` becomes `videoUrl`,
 * thumbnails are normalised, and userId/language default from the catalog source.
 * Returns null for entries without an id (they are not in web-lesson-index.json).
 */
export function mapCatalogLesson(jsonItem: unknown, languageCode: string, defaultUserId: string): Lesson | null {
	if (!isRecord(jsonItem)) return null;
	const id = dartString(jsonItem.id) ?? '';
	if (id === '') return null;

	let mediaUrl = dartString(jsonItem.videoUrl) ?? dartString(jsonItem.audioUrl);
	if (mediaUrl !== null && mediaUrl === '') mediaUrl = null;

	const rawImg = dartString(jsonItem.imageUrl);
	let effectiveImg: string | null = null;
	if (rawImg !== null && rawImg.trim() !== '') {
		effectiveImg = normalizeYouTubeThumbnail(rawImg);
	} else if (mediaUrl !== null && mediaUrl !== '') {
		effectiveImg = getYouTubeThumbnail(mediaUrl);
	}

	return parseLesson(
		{
			...jsonItem,
			id,
			userId: dartString(jsonItem.userId) ?? defaultUserId,
			language: dartString(jsonItem.language) ?? languageCode,
			videoUrl: mediaUrl,
			imageUrl: effectiveImg
		},
		id
	);
}

/**
 * `_generateSmartChunks` (reader_screen_web.dart:1038): transcript text as is, else
 * sentences, else content split by the language's sentence splitter; blanks removed.
 */
export function smartChunks(lesson: Pick<Lesson, 'transcript' | 'sentences' | 'content' | 'language'>): string[] {
	if (lesson.transcript.length > 0) return lesson.transcript.map((t) => t.text);
	let raw = lesson.sentences;
	if (raw.length === 0) raw = lesson.content.split(getSentenceSplitter(lesson.language));
	const out: string[] = [];
	for (const s of raw) {
		if (s.trim() !== '') out.push(s.trim());
	}
	return out;
}

export { canonicalLessonLanguage };
