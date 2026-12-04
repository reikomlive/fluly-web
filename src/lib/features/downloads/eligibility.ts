// Which lessons can be saved for offline listening, and the facts the download needs about one. A card is light (no media URL, no source,
// no rights fields), so the full lesson is read first: the bundled copy (/catalog/lessons/<id>.json) or Firestore `lessons/{id}`.
import type { LessonCard } from '../../domain/card';
import { allowsOfflineDownload, type DownloadLesson } from '../../domain/downloads';
import { parseLesson } from '../../domain/lesson';
import type { LessonView } from '../../domain/lesson-view';
import { getBackend } from '../../firebase/backend';

/** The lesson a download would fetch, or null when it is not direct audio whose source allows saving it (showLessonOptions `canDownloadAudio`). */
export async function downloadLessonFor(card: LessonCard, f: typeof fetch = fetch): Promise<DownloadLesson | null> {
	if (card.mediaKind !== 'audio') return null;
	try {
		const res = await f(`/catalog/lessons/${encodeURIComponent(card.id)}.json`);
		if (res.ok) {
			const v = (await res.json()) as LessonView;
			// A bundled view carries no source or rights fields: the catalog owner marker and the podcast block stand in for them.
			const lesson: DownloadLesson = {
				id: v.id, title: v.title, language: v.language, imageUrl: v.imageUrl, videoUrl: v.mediaUrl, type: v.type, userId: card.owner, source: '',
				metadata: v.podcast || card.owner === 'system_podcast' ? { contentType: 'podcast' } : {}, seriesId: card.seriesId, seriesTitle: v.seriesTitle, createdAt: card.createdAt
			};
			return allowsOfflineDownload(lesson) ? lesson : null;
		}
	} catch {
		/* offline or not bundled: try the lesson document */
	}
	try {
		const doc = await (await getBackend()).getSharedLesson(card.id);
		if (!doc) return null;
		const l = parseLesson(doc.data, card.id);
		const lesson: DownloadLesson = {
			id: l.id, title: l.title, language: l.language, imageUrl: l.imageUrl, videoUrl: l.videoUrl, type: l.type, userId: l.userId, source: l.source,
			metadata: l.metadata, seriesId: l.seriesId, seriesTitle: l.seriesTitle, createdAt: l.createdAt
		};
		return allowsOfflineDownload(lesson) ? lesson : null;
	} catch {
		return null;
	}
}

/** The podcast episodes of a language that the bulk sheet may offer (Flutter's podcastCatalog): the Home's audio section, as download lessons. */
export async function podcastCatalog(language: string, f: typeof fetch = fetch): Promise<DownloadLesson[]> {
	const { loadManifest, loadPage } = await import('../home/catalog-client');
	const manifest = await loadManifest(language, f);
	const pages = manifest?.sections.audio?.pages ?? 0;
	const cards: LessonCard[] = [];
	for (let page = 1; page <= pages; page++) cards.push(...(await loadPage(language, 'audio', page, f)));
	return cards
		.filter((c) => c.owner === 'system_podcast' && c.mediaKind === 'audio')
		.map((c) => ({
			id: c.id, title: c.title, language: c.language, imageUrl: c.imageUrl, videoUrl: null, type: 'audio', userId: c.owner, source: '', metadata: { contentType: 'podcast' },
			seriesId: c.seriesId, seriesTitle: c.seriesTitle, createdAt: c.createdAt
		}));
}

/** A catalog podcast comes without its audio URL (cards are light): read it just before it is queued. */
export async function withMediaUrl(lesson: DownloadLesson, f: typeof fetch = fetch): Promise<DownloadLesson | null> {
	if (lesson.videoUrl) return lesson;
	try {
		const res = await f(`/catalog/lessons/${encodeURIComponent(lesson.id)}.json`);
		if (!res.ok) return null;
		const v = (await res.json()) as LessonView;
		const full = { ...lesson, videoUrl: v.mediaUrl, imageUrl: v.imageUrl ?? lesson.imageUrl };
		return allowsOfflineDownload(full) ? full : null;
	} catch {
		return null;
	}
}
