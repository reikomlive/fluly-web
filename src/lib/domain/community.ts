// ForumPost / ForumComment (shared_models community_models.dart, community_lessons_service.dart) and small helpers.
type Raw = Record<string, unknown>;

export interface ForumPost {
	id: string;
	authorId: string;
	authorName: string;
	authorPhoto: string | null;
	content: string;
	language: string;
	likes: number;
	commentCount: number;
	createdAt: Date;
	tags: string[];
}
export interface ForumComment {
	id: string;
	authorId: string;
	authorName: string;
	authorPhoto: string;
	content: string;
	createdAt: Date;
}

/** LessonComment (shared_models comment_model.dart): the comment of a shared lesson; the text is in `text`, not `content`. */
export interface LessonComment {
	id: string;
	authorId: string;
	authorName: string;
	authorPhoto: string | null;
	text: string;
	createdAt: Date;
}

const s = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : 0);
export function toDate(v: unknown, fallback: Date = new Date()): Date {
	if (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number') return new Date((v as { seconds: number }).seconds * 1000);
	return fallback;
}
const https = (v: unknown): string | null => (typeof v === 'string' && /^https:\/\//i.test(v) ? v : null);

export function parseForumPost(id: string, m: Raw, now = new Date()): ForumPost {
	return {
		id,
		authorId: s(m.authorId),
		authorName: s(m.authorName, 'Anonymous'),
		authorPhoto: https(m.authorPhoto),
		content: s(m.content),
		language: s(m.language, 'en'),
		likes: n(m.likes),
		commentCount: n(m.commentCount),
		createdAt: toDate(m.createdAt, now),
		tags: Array.isArray(m.tags) ? m.tags.map(String) : []
	};
}

export function parseForumComment(id: string, m: Raw, now = new Date()): ForumComment {
	return { id, authorId: s(m.authorId), authorName: s(m.authorName, 'User'), authorPhoto: s(m.authorPhoto), content: s(m.content), createdAt: toDate(m.createdAt, now) };
}

export function parseLessonComment(id: string, m: Raw, now = new Date()): LessonComment {
	return { id, authorId: s(m.authorId), authorName: s(m.authorName, 'Anonymous'), authorPhoto: https(m.authorPhoto), text: s(m.text), createdAt: toDate(m.createdAt, now) };
}

/** The comment of a shared lesson as the backend writes it (the author is always the signed-in person; the text is trimmed and capped). */
export function newLessonComment(a: { uid: string; displayName: string; photoUrl: string | null; text: string }): { authorId: string; authorName: string; authorPhoto: string | null; text: string } {
	return { authorId: a.uid, authorName: a.displayName.trim() === '' ? 'User' : a.displayName.trim(), authorPhoto: a.photoUrl, text: a.text.trim().slice(0, 1000) };
}

/** The new post of CommunityScreen's "Ask a question" sheet. */
export function newForumPost(a: { id: string; uid: string; displayName: string; photoUrl: string | null; content: string; language: string }): Raw {
	return {
		authorId: a.uid,
		authorName: a.displayName.trim() === '' ? 'User' : a.displayName,
		authorPhoto: a.photoUrl,
		content: a.content.trim(),
		language: a.language,
		audioUrl: null,
		imageUrls: [],
		likes: 0,
		commentCount: 0,
		createdAt: { $serverTimestamp: true },
		tags: []
	};
}

/** Blocked authors are filtered out of the discussions feed. */
export const visiblePosts = (posts: ForumPost[], blocked: readonly string[]): ForumPost[] => posts.filter((p) => !blocked.includes(p.authorId));

/** "5m", "3h", "2d" style age. */
export function timeAgo(then: Date, now: Date = new Date()): string {
	const s = Math.max(0, Math.floor((now.getTime() - then.getTime()) / 1000));
	if (s < 60) return 'now';
	if (s < 3600) return `${Math.floor(s / 60)}m`;
	if (s < 86400) return `${Math.floor(s / 3600)}h`;
	if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
	return then.toLocaleDateString();
}

/** CommunityLessonCard._showShareSheet: the English text sent to a chat (Flutter's own link is lingua-flowy.web.app; the web writes fluly.io). */
export function communityLessonShareText(lesson: { id: string; title: string; difficulty: string; language: string }): string {
	const level = lesson.difficulty ? ` [${lesson.difficulty.toUpperCase()}]` : '';
	let language = lesson.language;
	try {
		language = new Intl.DisplayNames(['en'], { type: 'language' }).of(lesson.language) ?? lesson.language;
	} catch {
		// not a language code: show it as written
	}
	return `\u{1F4D6} ${lesson.title}${level}\n\u{1F30D} Language: ${language}\n\nLink: https://fluly.io/lesson/${encodeURIComponent(lesson.id)}`;
}
