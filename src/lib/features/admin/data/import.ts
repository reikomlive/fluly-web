// Import/Publish tab (import_publish.dart, ImportedLessonsCMSTab): publishes an imported lesson to the `lessons` collection with the exact map
// Flutter's _publish writes. In Flutter the imported lessons are the admin's own device-local imports (a JSON file on mobile, the
// `browser_local_lessons_v1` entry on Flutter Web), which the web cannot see. The web therefore takes the same lessons as JSON (one lesson,
// a list, or the `browser_local_lessons_v1` value, all in LessonModel.toMap shape) and validates every field before anything is written.
// It only ever writes `lessons/yt_<video id>` (set) or `lessons/<auto id>` (add); adminWrite refuses any other path (domain/admin-writes.ts).
// Flutter also uploads LOCAL video and subtitle files (Appwrite, Supabase storage); a browser has no access to those paths, so such lessons
// are refused here with a reason instead.
import type { Backend } from '$lib/firebase/backend';
import { isKnownLanguageCode } from '$lib/domain/language';
import { extractYouTubeVideoId } from '$lib/domain/youtube';
import { CONTENT_MAX, DOC_MAX, cleanTranscript, hasPlaceholderKey, httpUrlError } from './content';

type Store = Pick<Backend, 'adminGetDoc' | 'adminWrite'>;

export const IMPORT_MAX_LESSONS = 200;
export const IMPORT_MAX_BYTES = 8_000_000;
const SENTENCES_MAX = 5000;

export interface ImportCandidate {
	/** Position in the file (1-based), for messages. */
	n: number;
	title: string;
	language: string;
	type: string;
	sentenceCount: number;
	videoUrl: string | null;
	subtitleUrl: string | null;
	isYouTube: boolean;
	/** `yt_<video id>` for a YouTube lesson, else null (an automatic id). */
	id: string | null;
	/** The document to write, or the reason it cannot be published. */
	data: Record<string, unknown> | null;
	error: string | null;
	alreadyPublished: boolean;
}

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const optUrl = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const isYouTubeUrl = (u: string | null) => !!u && (u.includes('youtu.be') || u.includes('youtube.com'));

/** One LessonModel.toMap-shaped object to a candidate. Only the keys _publish writes are read; everything else in the input is ignored. */
export function toCandidate(raw: unknown, n: number): ImportCandidate {
	const base: ImportCandidate = { n, title: '', language: '', type: '', sentenceCount: 0, videoUrl: null, subtitleUrl: null, isYouTube: false, id: null, data: null, error: null, alreadyPublished: false };
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base, error: 'Not a lesson object.' };
	const m = raw as Record<string, unknown>;
	const title = s(m.title).trim();
	const language = s(m.language).trim();
	const type = s(m.type).trim() || 'text';
	const video = optUrl(m.videoUrl);
	let subtitle = optUrl(m.subtitleUrl);
	const image = optUrl(m.imageUrl);
	const yt = isYouTubeUrl(video);
	if (yt) subtitle = null; // YouTube lessons: the subtitle path is irrelevant (Flutter drops it)
	const sentences = Array.isArray(m.sentences) ? m.sentences : [];
	const c: ImportCandidate = { ...base, title: title || 'Untitled', language, type, sentenceCount: sentences.length, videoUrl: video, subtitleUrl: subtitle, isYouTube: yt, alreadyPublished: m.isPublished === true };
	const fail = (error: string) => ({ ...c, error });
	if (!title) return fail('The title is missing.');
	if (title.length > 300) return fail('The title is too long.');
	if (!isKnownLanguageCode(language)) return fail(`Unknown language "${language}".`);
	if (!/^[a-z_]{1,32}$/.test(type)) return fail(`Unknown type "${type}".`);
	const difficulty = s(m.difficulty).trim() || 'intermediate';
	if (!/^[A-Za-z0-9 _-]{1,32}$/.test(difficulty)) return fail('The difficulty is not valid.');
	const content = s(m.content);
	if (m.content !== undefined && m.content !== null && typeof m.content !== 'string') return fail('The content must be text.');
	if (content.length > CONTENT_MAX) return fail('The content is too long.');
	if (sentences.length > SENTENCES_MAX || !sentences.every((x) => typeof x === 'string' && x.length <= 2000)) return fail('The sentences must be a list of texts.');
	for (const [label, u] of [['The video', video], ['The subtitle file', subtitle], ['The image', image]] as const) {
		if (u === null) continue;
		if (!/^https?:\/\//i.test(u)) return fail(`${label} is a file on the device that imported it; publish this lesson from the app.`);
		const e = httpUrlError(u, label);
		if (e) return fail(e);
	}
	const transcript = m.transcript === undefined || m.transcript === null ? [] : cleanTranscript(m.transcript, true);
	if (typeof transcript === 'string') return fail(transcript);
	if (hasPlaceholderKey(m.sentences)) return fail('The sentences have a key starting with $.');
	let id: string | null = null;
	if (yt) {
		const vid = extractYouTubeVideoId(video);
		if (!vid) return fail('The YouTube link has no valid video id.');
		id = `yt_${vid}`;
	}
	const data: Record<string, unknown> = {
		title,
		title_lower: title.toLowerCase(),
		content,
		language,
		type,
		difficulty,
		sentences,
		transcript,
		videoUrl: video,
		subtitleUrl: subtitle,
		imageUrl: image,
		isFavorite: false,
		isLocal: false,
		isPublished: true,
		progress: 0,
		userId: 'admin',
		createdAt: { $serverTimestamp: true },
		updatedAt: { $serverTimestamp: true }
	};
	if (JSON.stringify(data).length > DOC_MAX) return fail('The lesson is too large.');
	return { ...c, id, data };
}

/** Parses the pasted or opened text: a lesson, a list of lessons, or an object with a `lessons` list. */
export function parseImport(text: string): { ok: true; lessons: ImportCandidate[] } | { ok: false; error: string } {
	if (text.length > IMPORT_MAX_BYTES) return { ok: false, error: 'The file is too large.' };
	let raw: unknown;
	try {
		raw = JSON.parse(text);
	} catch {
		return { ok: false, error: 'This is not valid JSON.' };
	}
	const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { lessons?: unknown }).lessons) ? (raw as { lessons: unknown[] }).lessons : [raw];
	if (list.length === 0) return { ok: false, error: 'No imported lessons.' };
	if (list.length > IMPORT_MAX_LESSONS) return { ok: false, error: `At most ${IMPORT_MAX_LESSONS} lessons at a time.` };
	return { ok: true, lessons: list.map((x, i) => toCandidate(x, i + 1)) };
}

/** Whether `lessons/yt_<id>` already exists (Flutter overwrites it without asking; the web asks first). */
export async function existingLesson(store: Store, c: ImportCandidate): Promise<boolean> {
	return c.id ? (await store.adminGetDoc(`lessons/${c.id}`)) !== null : false;
}

/** _publish step 3: the one Firestore write. Returns the lesson id. */
export async function publishLesson(store: Store, c: ImportCandidate): Promise<string> {
	if (!c.data || c.error) throw new Error(c.error ?? 'Not publishable.');
	const [id] = await store.adminWrite([c.id ? { op: 'set', path: `lessons/${c.id}`, data: c.data } : { op: 'add', path: 'lessons', data: c.data }]);
	return id;
}
