// AI Rewrite (screens/home/utils/lesson_card_utils.dart _showLevelSelector and _performRewrite, RewriteService.createRewrittenLesson).
// The text comes from the Supabase `web-tools` function (action `rewrite`); the free limit of 2 a day is kept on the server.

export const REWRITE_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'] as const;
export type RewriteLevel = (typeof REWRITE_LEVELS)[number];
/** The server refuses more than this many characters of a lesson text. */
export const MAX_REWRITE_CONTENT = 16_000;

export type RewriteAnswer = { kind: 'text'; content: string } | { kind: 'off' } | { kind: 'bad' };

/** `{configured:false}` (no key on the server) is "off", a text is kept as the server cleaned it, anything else is unusable. */
export function parseRewrite(data: unknown): RewriteAnswer {
	if (typeof data !== 'object' || data === null || Array.isArray(data)) return { kind: 'bad' };
	const d = data as Record<string, unknown>;
	if (d.configured === false) return { kind: 'off' };
	return typeof d.content === 'string' && d.content.trim() !== '' ? { kind: 'text', content: d.content } : { kind: 'bad' };
}

function fullSource(doc: Record<string, unknown>): string {
	const content = typeof doc.content === 'string' ? doc.content.trim() : '';
	return content !== '' ? content : Array.isArray(doc.sentences) ? doc.sentences.filter((s): s is string => typeof s === 'string').join(' ').trim() : '';
}

/** The text sent to the server: the lesson's `content`, or its sentences when the content is empty; null when there is nothing to rewrite. */
export function rewriteSource(doc: Record<string, unknown>): string | null {
	const text = fullSource(doc);
	return text === '' ? null : text.slice(0, MAX_REWRITE_CONTENT);
}

/** True when the lesson is longer than the server accepts, so only its first part is rewritten. */
export function rewriteIsCut(doc: Record<string, unknown>): boolean {
	return fullSource(doc).length > MAX_REWRITE_CONTENT;
}

/**
 * The lesson RewriteService builds, as the document LessonModel.toMap would store: a text lesson titled "<title> (<level>)" with
 * originality `ai_story`, source `ai`, a favorite, naming the original lesson's owner as its author.
 */
export function buildRewrittenLessonDoc(original: Record<string, unknown>, content: string, o: { id: string; uid: string; level: RewriteLevel; originalAuthorId: string | null; now: Date }): Record<string, unknown> {
	const str = (v: unknown) => (typeof v === 'string' ? v : null);
	return {
		id: o.id,
		userId: o.uid,
		title: `${str(original.title) ?? ''} (${o.level})`,
		language: str(original.language) ?? 'en',
		content,
		sentences: [],
		transcript: [],
		createdAt: o.now.toISOString(),
		progress: 0,
		imageUrl: str(original.imageUrl),
		isFavorite: true,
		type: 'text',
		originality: 'ai_story',
		difficulty: o.level,
		genre: str(original.genre) ?? 'general',
		source: 'ai',
		originalAuthorId: o.originalAuthorId,
		isPublic: false,
		isPublished: false,
		tags: [],
		likes: 0,
		views: 0,
		commentCount: 0,
		metadata: {},
		seriesId: str(original.seriesId),
		seriesTitle: str(original.seriesTitle),
		seriesIndex: typeof original.seriesIndex === 'number' ? original.seriesIndex : null,
		videoUrl: null,
		subtitleUrl: null,
		isLocal: false
	};
}
