// Port of packages/shared_models/lib/src/lesson/vocabulary_item.dart and the
// vocabulary write field set of reader_screen_web.dart:2630-2653.
import { isTimestampLike, timestampToIso, dartInt, dartString } from './lesson';

const INVALID_TRANSLATIONS = new Set([
	'',
	'loading...',
	'translating...',
	'translation pending...',
	'no translation found',
	'translation failed',
	'null',
	'undefined'
]);

export function normalizeTranslation(value: string | null | undefined): string {
	return (value ?? '').replace(/\s+/g, ' ').trim();
}

export function hasUsableTranslation(value: string | null | undefined): boolean {
	const n = normalizeTranslation(value);
	return n !== '' && !INVALID_TRANSLATIONS.has(n.toLowerCase());
}

export type ReviewMode = 'recognition' | 'cloze' | 'listening' | 'production';
const REVIEW_MODES: readonly ReviewMode[] = ['recognition', 'cloze', 'listening', 'production'];

export interface VocabularyItem {
	id: string;
	userId: string;
	word: string;
	baseForm: string;
	language: string;
	translation: string;
	status: number;
	timesEncountered: number;
	lastReviewed: Date;
	createdAt: Date;
	notes: string | null;
	learnedAt: Date | null;
	sourceVideoUrl: string | null;
	timestamp: number | null;
	sentenceContext: string | null;
	sourceLessonId: string | null;
	sourceAudioUrl: string | null;
	audioEnd: number | null;
	inflections: string[];
	stability: number;
	difficulty: number;
	lapses: number;
	reviewCount: number;
	dueAt: Date;
	isSuspended: boolean;
	suspensionReason: string | null;
	lastReviewMode: ReviewMode;
	reviewModeCounts: Record<string, number>;
	lastEncounteredAt: Date | null;
	authenticEncounterCount: number;
	recentSourceLessonIds: string[];
}

const STABILITY = [0.2, 0.5, 1.5, 4.0, 10.0, 30.0];
const LEGACY_INTERVAL_DAYS = [0, 0, 2, 6, 13, 29];
const DAY_MS = 86_400_000;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function parseDate(v: unknown, now: Date): Date {
	if (v === null || v === undefined) return now;
	if (isTimestampLike(v)) return new Date(timestampToIso(v));
	if (v instanceof Date) return v;
	if (typeof v === 'string') {
		const t = Date.parse(v);
		return Number.isNaN(t) ? now : new Date(t);
	}
	if (typeof v === 'number' && Number.isInteger(v)) return new Date(v);
	return now;
}

function parseNullableDate(v: unknown): Date | null {
	if (v === null || v === undefined) return null;
	if (isTimestampLike(v)) return new Date(timestampToIso(v));
	if (v instanceof Date) return v;
	if (typeof v === 'string') {
		const t = Date.parse(v);
		return Number.isNaN(t) ? null : new Date(t);
	}
	return null;
}

function parseDouble(v: unknown): number | null {
	if (v === null || v === undefined) return null;
	if (typeof v === 'number') return v;
	if (typeof v === 'string') {
		const n = Number(v.trim());
		return v.trim() !== '' && Number.isFinite(n) ? n : null;
	}
	return null;
}

function parseStringSet(v: unknown): string[] {
	if (!Array.isArray(v)) return [];
	const out = new Set<string>();
	for (const e of v) {
		const s = (dartString(e) ?? 'null').trim();
		if (s !== '') out.add(s);
	}
	return [...out];
}

/** VocabularyItem.fromMap. Missing userId is filled from `userIdFromPath` (plan 6.2). */
export function parseVocabularyItem(
	map: unknown,
	id: string,
	opts: { now?: Date; userIdFromPath?: string } = {}
): VocabularyItem {
	const now = opts.now ?? new Date();
	const m = (typeof map === 'object' && map !== null && !Array.isArray(map) ? map : {}) as Record<string, unknown>;
	const status = clamp(dartInt(m.status, 0), 0, 5);
	const lastReviewed = parseDate(m.lastReviewed, now);
	const dueAt =
		parseNullableDate(m.dueAt) ?? new Date(lastReviewed.getTime() + LEGACY_INTERVAL_DAYS[status] * DAY_MS);
	const modeName = dartString(m.lastReviewMode);
	const lastReviewMode = REVIEW_MODES.find((x) => x === modeName) ?? 'recognition';
	const counts: Record<string, number> = {};
	if (typeof m.reviewModeCounts === 'object' && m.reviewModeCounts !== null && !Array.isArray(m.reviewModeCounts)) {
		for (const [k, v] of Object.entries(m.reviewModeCounts)) counts[k] = dartInt(v, 0);
	}
	return {
		id,
		userId: dartString(m.userId) ?? opts.userIdFromPath ?? '',
		word: dartString(m.word) ?? '',
		baseForm: dartString(m.baseForm) ?? '',
		language: dartString(m.language) ?? '',
		translation: dartString(m.translation) ?? '',
		status,
		timesEncountered: dartInt(m.timesEncountered, 1),
		lastReviewed,
		createdAt: parseDate(m.createdAt, now),
		notes: dartString(m.notes),
		learnedAt: parseNullableDate(m.learnedAt),
		sourceVideoUrl: dartString(m.sourceVideoUrl),
		timestamp: parseDouble(m.timestamp),
		sentenceContext: dartString(m.sentenceContext),
		sourceLessonId: dartString(m.sourceLessonId),
		sourceAudioUrl: dartString(m.sourceAudioUrl),
		audioEnd: parseDouble(m.audioEnd),
		inflections: parseStringSet(m.inflections),
		stability: parseDouble(m.stability) ?? STABILITY[status],
		difficulty: parseDouble(m.difficulty) ?? clamp(6.5 - status * 0.5, 1, 10),
		lapses: dartInt(m.lapses, 0),
		reviewCount: dartInt(m.reviewCount, 0),
		dueAt,
		isSuspended: m.isSuspended === true,
		suspensionReason: dartString(m.suspensionReason),
		lastReviewMode,
		reviewModeCounts: counts,
		lastEncounteredAt: parseNullableDate(m.lastEncounteredAt),
		authenticEncounterCount: dartInt(m.authenticEncounterCount, 0),
		recentSourceLessonIds: parseStringSet(m.recentSourceLessonIds)
	};
}

/** Does a stored vocabulary language belong to this lesson language? (reader_screen_web.dart:812-820) */
export function vocabularyMatchesLanguage(stored: unknown, lessonLanguage: string): boolean {
	const s = (typeof stored === 'string' ? stored : '').trim().replaceAll('_', '-').toLowerCase();
	// Old records may have no language: keep them, as Flutter does.
	if (s === '') return true;
	return s === lessonLanguage || s.split('-')[0] === lessonLanguage;
}

// ---- write field set -------------------------------------------------------

/** Placeholders the Firestore layer turns into FieldValue/Timestamp. Keeps this module SDK free. */
export type FieldPlaceholder =
	| { $increment: number }
	| { $serverTimestamp: true }
	| { $timestamp: string };

export interface WordSaveInput {
	word: string;
	baseForm: string;
	/** `widget.lesson.language`, the raw lesson language (not canonicalised), as Flutter writes it. */
	language: string;
	translation: string;
	status: number;
	xpGained: number;
	isAutoMark: boolean;
	learnedAt: Date | null;
	sourceVideoUrl: string | null;
	timestamp: number | null;
	sentenceContext: string | null;
}

export interface VocabularyWrite {
	word: string;
	baseForm: string;
	language: string;
	translation: string;
	status: number;
	xpGained: FieldPlaceholder;
	timesEncountered: FieldPlaceholder;
	lastReviewed: FieldPlaceholder;
	learnedAt: FieldPlaceholder | null;
	sourceVideoUrl: string | null;
	timestamp: number | null;
	sentenceContext: string | null;
}

/** Exactly the 12 fields reader_screen_web.dart:2630-2653 writes with merge:true. */
export function buildVocabularyWrite(i: WordSaveInput): VocabularyWrite {
	return {
		word: i.word,
		baseForm: i.baseForm,
		language: i.language,
		translation: i.translation,
		status: i.status,
		// 0 for an auto-mark keeps leaderboards honest.
		xpGained: { $increment: i.isAutoMark ? 0 : i.xpGained },
		timesEncountered: { $increment: 1 },
		lastReviewed: { $serverTimestamp: true },
		learnedAt: i.learnedAt ? { $timestamp: i.learnedAt.toISOString() } : null,
		sourceVideoUrl: i.sourceVideoUrl,
		timestamp: i.timestamp,
		sentenceContext: i.sentenceContext
	};
}

export const VOCABULARY_WRITE_KEYS = [
	'word',
	'baseForm',
	'language',
	'translation',
	'status',
	'xpGained',
	'timesEncountered',
	'lastReviewed',
	'learnedAt',
	'sourceVideoUrl',
	'timestamp',
	'sentenceContext'
] as const;

// ---- full document (VocabularyItem.toMap) ------------------------------------------------------------------

const ts = (d: Date): { $timestamp: string } => ({ $timestamp: d.toISOString() });
const tsOrNull = (d: Date | null) => (d ? ts(d) : null);

/** VocabularyItem.toMap(): every field, with Firestore Timestamps as {$timestamp} placeholders. Written with merge:true. */
export function vocabularyToMap(i: VocabularyItem): Record<string, unknown> {
	return {
		userId: i.userId,
		word: i.word,
		baseForm: i.baseForm,
		language: i.language,
		translation: i.translation,
		status: i.status,
		timesEncountered: i.timesEncountered,
		lastReviewed: ts(i.lastReviewed),
		createdAt: ts(i.createdAt),
		notes: i.notes,
		learnedAt: tsOrNull(i.learnedAt),
		sourceVideoUrl: i.sourceVideoUrl,
		timestamp: i.timestamp,
		sentenceContext: i.sentenceContext,
		sourceLessonId: i.sourceLessonId,
		sourceAudioUrl: i.sourceAudioUrl,
		audioEnd: i.audioEnd,
		inflections: i.inflections,
		stability: i.stability,
		difficulty: i.difficulty,
		lapses: i.lapses,
		reviewCount: i.reviewCount,
		dueAt: ts(i.dueAt),
		isSuspended: i.isSuspended,
		suspensionReason: i.suspensionReason,
		lastReviewMode: i.lastReviewMode,
		reviewModeCounts: i.reviewModeCounts,
		lastEncounteredAt: tsOrNull(i.lastEncounteredAt),
		authenticEncounterCount: i.authenticEncounterCount,
		recentSourceLessonIds: i.recentSourceLessonIds
	};
}

/**
 * The document a review writes to: the document's own stored id. Flutter's VocabularyService.updateVocabulary writes to the
 * lowercased, trimmed WORD instead, which creates a second document whenever that differs from the stored id (known Flutter
 * issue, see ARCHITECTURE.md). Writing in place is strictly more compatible. Falls back to the word only when there is no id.
 */
export const reviewDocId = (i: VocabularyItem) => (i.id.trim() !== '' ? i.id.trim() : i.word.toLowerCase().trim());
