// Content CMS tab (content_cms_tab.dart): list, search, add, edit and delete documents of the `lessons` collection, and the
// "repair" button that rewrites `title_lower`. Same queries and the same document keys as Flutter; this file is the only place in
// the web that knows them. Every write goes through adminWrite, which only accepts `lessons/{id}` (domain/admin-writes.ts).
import type { AdminDoc, Backend } from '$lib/firebase/backend';
import { ADMIN_BATCH_LIMIT, SAFE_DOC_ID } from '$lib/domain/admin-writes';
import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
import { getLangCode, isKnownLanguageCode } from '$lib/domain/language';
import { extractYouTubeVideoId } from '$lib/domain/youtube';

type Store = Pick<Backend, 'adminGetDoc' | 'adminQuery' | 'adminWrite'>;

export const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'] as const;
export const LANGUAGES = [...AVAILABLE_LANGUAGES].sort((a, b) => a[1].localeCompare(b[1]));
/** Firestore's document limit is 1 MiB; a lesson's text and transcript stay well below it. */
export const CONTENT_MAX = 300_000;
export const TRANSCRIPT_MAX = 5000;
const TITLE_MAX = 300;
const URL_MAX = 2048;

export interface LessonRow {
	id: string;
	title: string;
	language: string;
	difficulty: string;
}
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
export const toRow = (d: { id: string; data: Record<string, unknown> }): LessonRow => ({ id: d.id, title: str(d.data.title, 'Untitled'), language: str(d.data.language, 'en'), difficulty: str(d.data.difficulty, 'unknown') });

/** _getStream: the newest 50 by `createdAt`, or a `title_lower` prefix search (Flutter streams it live; the web reads it once per search). */
export async function listLessons(store: Store, search: string): Promise<LessonRow[]> {
	const q = search.toLowerCase();
	const docs: AdminDoc[] = q
		? await store.adminQuery({ path: 'lessons', orderBy: [['title_lower', 'asc']], startAt: [q], endAt: [`${q}\uf8ff`], limit: 100 })
		: await store.adminQuery({ path: 'lessons', orderBy: [['createdAt', 'desc']], limit: 50 });
	return docs.map(toRow);
}

export interface LessonForm {
	title: string;
	content: string;
	videoUrl: string;
	imageUrl: string;
	language: string;
	difficulty: string;
	/** The transcript as JSON text (an array of {start, end, text}). */
	transcript: string;
}

/** _LessonEditorDialogState.initState */
export function formFromDoc(data: Record<string, unknown> | null): LessonForm {
	const d = data ?? {};
	return {
		title: str(d.title),
		content: str(d.content),
		videoUrl: str(d.videoUrl),
		imageUrl: str(d.imageUrl),
		language: getLangCode(str(d.language, 'en')),
		difficulty: str(d.difficulty, 'intermediate'),
		transcript: Array.isArray(d.transcript) ? JSON.stringify(d.transcript, null, 2) : '[]'
	};
}

export type TranscriptLine = { start: number; end: number; text: string };

/** True when a parsed JSON value has a key starting with "$" anywhere: those are the backend's write placeholders ({$serverTimestamp}, {$delete}, ...),
 * so text pasted by the admin must never contain one. */
export function hasPlaceholderKey(v: unknown): boolean {
	if (Array.isArray(v)) return v.some(hasPlaceholderKey);
	if (v && typeof v === 'object') return Object.entries(v).some(([k, x]) => k.startsWith('$') || hasPlaceholderKey(x));
	return false;
}

/**
 * The transcript list. Strict (Import/Publish, whose Flutter code writes exactly {start, end, text}): every entry has numeric start and end seconds
 * and a text, and only those keys are kept. Not strict (CMS, whose Flutter code writes the parsed JSON as typed): entries must be objects and are
 * kept as they are, so editing a lesson never drops fields the reader uses.
 */
export function cleanTranscript(raw: unknown, strict: boolean): unknown[] | string {
	if (!Array.isArray(raw)) return 'The transcript must be a JSON list.';
	if (raw.length > TRANSCRIPT_MAX) return `At most ${TRANSCRIPT_MAX} transcript lines.`;
	if (hasPlaceholderKey(raw)) return 'The transcript has a key starting with $.';
	const out: unknown[] = [];
	for (const [i, t] of raw.entries()) {
		if (!t || typeof t !== 'object' || Array.isArray(t)) return `Transcript line ${i + 1} is not an object.`;
		if (!strict) {
			out.push(t);
			continue;
		}
		const { start, end, text } = t as Record<string, unknown>;
		if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) return `Transcript line ${i + 1} needs start and end seconds.`;
		if (typeof text !== 'string' || text.length > 2000) return `Transcript line ${i + 1} needs a text.`;
		out.push({ start, end, text });
	}
	return out;
}

/** A lesson document must stay well under Firestore's 1 MiB limit. */
export const DOC_MAX = 900_000;

export function httpUrlError(v: string, label: string): string | null {
	if (v === '') return null;
	if (v.length > URL_MAX) return `${label} is too long.`;
	try {
		const u = new URL(v);
		return u.protocol === 'https:' || u.protocol === 'http:' ? null : `${label} must be a web address.`;
	} catch {
		return `${label} must be a web address.`;
	}
}

/** _save: the content split into sentences after . ! or ? */
export const splitSentences = (content: string) => content.split(/(?<=[.!?])\s+/).filter((s) => s.trim() !== '');

export type Built = { ok: true; id: string | null; data: Record<string, unknown> } | { ok: false; error: string };

/** The document _save writes, after the checks (Flutter checks only that title and content are not empty and that the transcript parses). */
export function buildLesson(f: LessonForm, isNew: boolean): Built {
	const title = f.title.trim();
	const content = f.content.trim();
	if (!title) return { ok: false, error: 'The title is required.' };
	if (title.length > TITLE_MAX) return { ok: false, error: 'The title is too long.' };
	if (!content) return { ok: false, error: 'The content is required.' };
	if (content.length > CONTENT_MAX) return { ok: false, error: 'The content is too long.' };
	if (!isKnownLanguageCode(f.language)) return { ok: false, error: 'Choose a language.' };
	if (!(DIFFICULTIES as readonly string[]).includes(f.difficulty)) return { ok: false, error: 'Choose a difficulty.' };
	const video = f.videoUrl.trim();
	const image = f.imageUrl.trim();
	const urlError = httpUrlError(video, 'The YouTube URL') ?? httpUrlError(image, 'The image URL');
	if (urlError) return { ok: false, error: urlError };
	let parsed: unknown;
	try {
		parsed = JSON.parse(f.transcript || '[]');
	} catch {
		return { ok: false, error: 'Invalid JSON Transcript.' };
	}
	const transcript = cleanTranscript(parsed, false);
	if (typeof transcript === 'string') return { ok: false, error: transcript };
	const data: Record<string, unknown> = {
		title,
		title_lower: title.toLowerCase(),
		content,
		videoUrl: video || null,
		imageUrl: image || null,
		language: f.language,
		difficulty: f.difficulty,
		sentences: splitSentences(f.content),
		transcript,
		isFavorite: false,
		progress: 0,
		updatedAt: { $serverTimestamp: true }
	};
	if (JSON.stringify(data).length > DOC_MAX) return { ok: false, error: 'The lesson is too large.' };
	if (!isNew) return { ok: true, id: null, data };
	data.createdAt = { $serverTimestamp: true };
	data.userId = 'admin';
	const yt = video.includes('youtu') ? extractYouTubeVideoId(video) : null;
	return { ok: true, id: yt ? `yt_${yt}` : null, data };
}

export async function getLesson(store: Store, id: string): Promise<Record<string, unknown> | null> {
	if (!SAFE_DOC_ID.test(id)) return null;
	return store.adminGetDoc(`lessons/${id}`);
}

/** Saves a new lesson (`yt_<video id>` set, or an automatic id) or updates an existing one. Returns the id. */
export async function saveLesson(store: Store, f: LessonForm, existingId: string | null): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
	const b = buildLesson(f, existingId === null);
	if (!b.ok) return b;
	if (existingId !== null) {
		if (!SAFE_DOC_ID.test(existingId)) return { ok: false, error: 'Unknown lesson.' };
		await store.adminWrite([{ op: 'update', path: `lessons/${existingId}`, data: b.data }]);
		return { ok: true, id: existingId };
	}
	const [id] = b.id ? await store.adminWrite([{ op: 'set', path: `lessons/${b.id}`, data: b.data }]) : await store.adminWrite([{ op: 'add', path: 'lessons', data: b.data }]);
	return { ok: true, id };
}

export async function deleteLesson(store: Store, id: string): Promise<void> {
	if (!SAFE_DOC_ID.test(id)) throw new Error('Unknown lesson.');
	await store.adminWrite([{ op: 'delete', path: `lessons/${id}` }]);
}

/** _fixOldData: `title_lower` for every lesson that has a title, in batches. Flutter reads the whole collection; so does this. Returns the count. */
export async function fixTitleIndex(store: Store): Promise<number> {
	const docs = await store.adminQuery({ path: 'lessons' });
	const updates = docs.filter((d) => d.data.title != null && SAFE_DOC_ID.test(d.id)).map((d) => ({ op: 'update' as const, path: `lessons/${d.id}`, data: { title_lower: String(d.data.title).toLowerCase().trim() } }));
	for (let i = 0; i < updates.length; i += ADMIN_BATCH_LIMIT) await store.adminWrite(updates.slice(i, i + ADMIN_BATCH_LIMIT));
	return updates.length;
}

/** _convertSubtitleFormat: SRT or VTT text to transcript JSON; null when no timestamps were found. */
export function convertSrt(text: string): TranscriptLine[] | null {
	const time = /(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})/;
	const parse = (t: string) => {
		const [h, m, s] = t.replace(',', '.').split(':');
		return Number(h) * 3600 + Number(m) * 60 + Number(s);
	};
	const out: TranscriptLine[] = [];
	for (const block of text.split(/\n\s*\n/)) {
		const match = time.exec(block);
		if (!match) continue;
		let content = '';
		let found = false;
		for (const line of block.split('\n')) {
			if (line.includes('-->')) {
				found = true;
				continue;
			}
			if (found) {
				const clean = line.replace(/<[^>]*>/g, '').trim();
				if (clean && !/^\d+$/.test(clean)) content += `${clean} `;
			}
		}
		if (content) out.push({ start: parse(match[1]), end: parse(match[2]), text: content.trim() });
	}
	return out.length ? out : null;
}
