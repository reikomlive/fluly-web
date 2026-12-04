// PracticePost / PracticeCorrection (shared_models practice_model.dart) and PracticeBloc's merging (blocs/practice/practice_bloc.dart).
type Raw = Record<string, unknown>;

export interface PracticePost {
	id: string;
	userId: string;
	displayName: string;
	userPhotoUrl: string | null;
	textContent: string;
	audioUrl: string | null;
	language: string;
	relatedWords: string[];
	createdAt: Date;
	correctionCount: number;
}
export interface PracticeCorrection {
	id: string;
	postId: string;
	userId: string;
	displayName: string;
	userPhotoUrl: string | null;
	correctedText: string;
	feedback: string;
	audioFeedbackUrl: string | null;
	createdAt: Date;
}

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const https = (v: unknown): string | null => (typeof v === 'string' && /^https:\/\//i.test(v) ? v : null);
const date = (v: unknown, now: Date): Date => (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number' ? new Date((v as { seconds: number }).seconds * 1000) : now);

export function parsePracticePost(id: string, m: Raw, now = new Date()): PracticePost {
	return {
		id,
		userId: s(m.userId),
		displayName: s(m.displayName),
		userPhotoUrl: https(m.userPhotoUrl),
		textContent: s(m.textContent),
		audioUrl: https(m.audioUrl),
		language: typeof m.language === 'string' ? m.language : 'en',
		relatedWords: Array.isArray(m.relatedWords) ? m.relatedWords.map(String) : [],
		createdAt: date(m.createdAt, now),
		correctionCount: typeof m.correctionCount === 'number' ? Math.trunc(m.correctionCount) : 0
	};
}

export function parseCorrection(id: string, m: Raw, now = new Date()): PracticeCorrection {
	return { id, postId: s(m.postId), userId: s(m.userId), displayName: s(m.displayName), userPhotoUrl: https(m.userPhotoUrl), correctedText: s(m.correctedText), feedback: s(m.feedback), audioFeedbackUrl: https(m.audioFeedbackUrl), createdAt: date(m.createdAt, now) };
}

/** `_mergePosts`: de-duplicated by id (first wins), newest first. */
export function mergePosts(...lists: PracticePost[][]): PracticePost[] {
	const byId = new Map<string, PracticePost>();
	for (const list of lists) for (const p of list) if (!byId.has(p.id)) byId.set(p.id, p);
	return [...byId.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** The words offered in the practice screen and the new post dialog: the learner's words of the language with status 0 to 2 (screen) or 0 to 3 (dialog), lower case. */
export function learningWords(items: ReadonlyArray<{ word: string; language: string; status: number }>, language: string, below: 3 | 4): string[] {
	return items.filter((i) => i.language.toLowerCase() === language.toLowerCase() && i.status >= 0 && i.status < below).map((i) => i.word.toLowerCase());
}

/** PracticePost.toMap for a new post (the id is assigned by Firestore `add`). */
export function newPracticePostDoc(a: { uid: string; displayName: string; photoUrl: string | null; text: string; language: string; relatedWords: string[]; audioUrl?: string | null }): Raw {
	return {
		userId: a.uid,
		displayName: a.displayName,
		userPhotoUrl: a.photoUrl,
		textContent: a.text.trim(),
		audioUrl: a.audioUrl ?? null,
		storageProvider: a.audioUrl ? 'supabase' : null,
		language: a.language,
		relatedWords: a.relatedWords.map((w) => w.toLowerCase()),
		createdAt: { $serverTimestamp: true },
		correctionCount: 0
	};
}

/** PracticeCorrection.toMap */
export function newCorrectionDoc(a: { postId: string; uid: string; displayName: string; photoUrl: string | null; correctedText: string; feedback: string; audioUrl?: string | null }): Raw {
	return { postId: a.postId, userId: a.uid, displayName: a.displayName, userPhotoUrl: a.photoUrl, correctedText: a.correctedText.trim(), feedback: a.feedback.trim(), audioFeedbackUrl: a.audioUrl ?? null, createdAt: { $serverTimestamp: true } };
}

export const PRACTICE_PAGE = 10;

/** The practice post link. PracticePostOptionsSheet writes siteUrl/practice/<id>, but neither the app nor the web has a page for one post,
 *  so the link opens the Practice feed on the canonical domain instead of a dead page. */
export const practiceShareLink = (_id: string): string => 'https://fluly.io/practice';
/** PracticePostOptionsSheet._showShareSheet: the English text sent to a chat. */
export const practiceShareText = (post: { displayName: string; textContent: string }): string => `${post.displayName} shared a practice post:\n\n"${post.textContent}"\n\nCheck it out on Fluly!`;
