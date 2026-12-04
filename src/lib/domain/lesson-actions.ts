// The lesson options menu (screens/home/utils/lesson_card_utils.dart showLessonOptions): which actions a person gets on a lesson card,
// and the lesson document a "Save & Copy" writes for a bundled lesson.
import { cardImage, type LessonCard } from './card';
import type { LessonView } from './lesson-view';

export type LessonAction = 'rewrite' | 'publish' | 'download' | 'bulk' | 'favorite' | 'playlist' | 'share' | 'delete';

export interface LessonMenuEntry {
	action: LessonAction;
	/** The English label (an i18n key). */
	label: string;
	/** The Pro badge of a tile (AI Rewrite for a person without Premium). */
	pro?: boolean;
}

/** Owner: `card.owner` is the Firestore userId of the lesson (the signed-in person's uid for their own lessons). */
export function isOwnLesson(card: Pick<LessonCard, 'owner'>, uid: string | null): boolean {
	return uid !== null && uid !== '' && card.owner === uid;
}

/** `isCreatedByMe`: the owner wrote it (a saved copy of somebody else's lesson names its original author). */
export function isCreatedByMe(card: Pick<LessonCard, 'owner' | 'originalAuthorId'>, uid: string | null): boolean {
	return isOwnLesson(card, uid) && (card.originalAuthorId == null || card.originalAuthorId === uid);
}

/**
 * Flutter's order: AI Rewrite, Publish/Unpublish (owner), Download and Bulk download (direct audio that may be saved, `downloads`), Favorite/Unfavorite
 * or Save & Copy, Playlist, Share, Delete (owner). Guests get Download and Share: the other actions need an account (Flutter does nothing for them).
 */
export function menuEntries(
	card: Pick<LessonCard, 'owner' | 'isFavorite' | 'isPublic'>,
	uid: string | null,
	downloads: { label: string; bulk: boolean } | null = null,
	/** Given: AI Rewrite comes first, for everyone (a guest is asked to sign in), with the Pro badge unless the person has Premium. */
	rewrite: { premium: boolean } | null = null
): LessonMenuEntry[] {
	const owner = isOwnLesson(card, uid);
	const out: LessonMenuEntry[] = [];
	if (rewrite) out.push({ action: 'rewrite', label: 'AI Rewrite', pro: !rewrite.premium });
	if (uid) {
		if (owner) out.push({ action: 'publish', label: card.isPublic ? 'Unpublish' : 'Publish' });
	}
	if (downloads) {
		out.push({ action: 'download', label: downloads.label });
		if (downloads.bulk) out.push({ action: 'bulk', label: 'Bulk download' });
	}
	if (uid) {
		out.push({ action: 'favorite', label: owner ? (card.isFavorite ? 'Unfavorite' : 'Favorite') : 'Save & Copy' });
		out.push({ action: 'playlist', label: 'Playlist' });
	}
	out.push({ action: 'share', label: 'Share' });
	if (owner) out.push({ action: 'delete', label: 'Delete' });
	return out;
}

/** "Cannot share local videos." (a local video exists only in this browser). */
export function publishBlocked(card: Pick<LessonCard, 'isLocal' | 'mediaKind' | 'type'>): boolean {
	return card.isLocal === true && (card.type === 'video' || card.mediaKind === 'video');
}

/** The thumbnail a playlist keeps (`lesson.imageUrl ?? ''`). */
export const playlistThumbnail = (card: Pick<LessonCard, 'id' | 'imageUrl'>): string => cardImage(card) ?? '';

/**
 * A bundled lesson (served as a LessonView) as the document LessonModel.toMap would store, for "Save & Copy".
 * The reader only needs text, timing and media, so those are what is kept; the copy belongs to `uid` and names the original author.
 */
export function viewToLessonDoc(view: LessonView, o: { uid: string; originalAuthorId: string; now: Date }): Record<string, unknown> {
	const timed = view.starts !== null && view.ends !== null;
	return {
		userId: o.uid,
		title: view.title,
		language: view.language,
		content: view.chunks.join(' '),
		sentences: view.chunks,
		transcript: timed ? view.chunks.map((text, i) => ({ text, start: view.starts?.[i] ?? 0, end: view.ends?.[i] ?? 0 })) : [],
		createdAt: o.now.toISOString(),
		progress: 0,
		imageUrl: view.imageUrl,
		type: view.type,
		difficulty: view.difficulty,
		genre: view.genre,
		originalAuthorId: o.originalAuthorId,
		tags: view.tags ?? [],
		metadata: view.durationSeconds === null ? {} : { durationSeconds: view.durationSeconds },
		seriesTitle: view.seriesTitle,
		videoUrl: view.mediaUrl,
		subtitleUrl: view.subtitleUrl ?? null
	};
}
