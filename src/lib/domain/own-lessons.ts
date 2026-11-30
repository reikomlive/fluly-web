// "My Library" (screens/library/library_screen.dart:186-250): the signed-in person's own lessons, split into the three sections.
// Flutter keeps every lesson with `userId == uid` and `language == code` in `lessons/{id}` (LessonService.getLessons).
import { toCard, type LessonCard } from './card';
import { parseLesson, type Lesson } from './lesson';

export interface OwnSections {
	imported: LessonCard[];
	stories: LessonCard[];
	videos: LessonCard[];
}

/** `l.type == 'video' || videoUrl non-empty`. */
export function isVideoLesson(l: Pick<Lesson, 'type' | 'videoUrl'>): boolean {
	return l.type === 'video' || (l.videoUrl?.trim() ?? '') !== '';
}

/** A light card plus the fields the library sections and the options menu need. `text` is a bounded sample for the "% known" bar. */
export function toOwnCard(lesson: Lesson, uid: string): LessonCard & { isVideo: boolean } {
	const text = (lesson.content.trim() !== '' ? lesson.content : lesson.sentences.join(' ')).slice(0, 4000);
	return {
		...toCard(lesson, uid),
		isFavorite: lesson.isFavorite,
		isPublic: lesson.isPublic,
		isLocal: lesson.isLocal,
		originalAuthorId: lesson.originalAuthorId,
		text,
		isVideo: isVideoLesson(lesson)
	};
}

export function ownCardsFromDocs(docs: Array<{ id: string; data: Record<string, unknown> }>, uid: string): Array<LessonCard & { isVideo: boolean }> {
	return docs.map((d) => toOwnCard(parseLesson(d.data, d.id), uid));
}

/**
 * Flutter: imported = `isLocal`; text = cloud and not a video and (favourite or `ai_story`); videos = cloud video and favourite.
 * Flutter's web import saves a cloud lesson that is not a favourite, which no section shows, so a lesson that fits no section
 * is listed under Imported here (otherwise a web import would vanish).
 */
export function sectionOwn(cards: Array<LessonCard & { isVideo?: boolean }>): OwnSections {
	const out: OwnSections = { imported: [], stories: [], videos: [] };
	for (const c of cards) {
		if (c.isLocal) out.imported.push(c);
		else if (!c.isVideo && (c.isFavorite || c.type === 'ai_story')) out.stories.push(c);
		else if (c.isVideo && c.isFavorite) out.videos.push(c);
		else out.imported.push(c);
	}
	return out;
}
