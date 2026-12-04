// The lesson options menu (screens/home/utils/lesson_card_utils.dart showLessonOptions): which actions a person gets on a lesson card.
// The document a "Save & Copy" writes is the whole lesson: lessonToMap, served as /catalog/copy/<id>.json.
import { cardImage, type LessonCard } from './card';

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
