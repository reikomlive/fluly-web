// RecommendationVideoIdentity: the media behind a lesson, so a recommendation row never shows the same video twice under two
// lesson records. Cards carry no video URL, so the YouTube id comes from the thumbnail (i.ytimg.com/vi/<id>/...) or a yt_<id> lesson id.
import type { LessonCard } from './card';

const THUMB_ID = /(?:ytimg\.com|youtube\.com|youtu\.be)\/(?:vi(?:_webp)?\/)?([\w-]{11})(?:[/?#.]|$)/i;

export function videoIdentity(card: Pick<LessonCard, 'id' | 'imageUrl'>): string {
	const fromThumb = card.imageUrl ? THUMB_ID.exec(card.imageUrl)?.[1] : undefined;
	const fromId = /^yt_([\w-]{11})$/.exec(card.id)?.[1];
	const yt = fromThumb ?? fromId;
	return yt ? `youtube:${yt.toLowerCase()}` : `lesson:${card.id.trim()}`;
}

export const isVideoCard = (c: Pick<LessonCard, 'type' | 'mediaKind'>): boolean => c.type.toLowerCase() === 'video' || c.mediaKind === 'video';

/** uniqueVideos: video lessons only, first of each identity, without `excluded`. */
export function uniqueVideos<T extends LessonCard>(cards: Iterable<T>, excluded: string | null = null): T[] {
	const seen = new Set<string>();
	const out: T[] = [];
	for (const c of cards) {
		if (!isVideoCard(c)) continue;
		const id = videoIdentity(c);
		if (id === excluded || seen.has(id)) continue;
		seen.add(id);
		out.push(c);
	}
	return out;
}
