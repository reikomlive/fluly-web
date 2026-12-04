// Port of reader_screen_web.dart `_usableMediaUrl` (:202) and `_determineMediaType` (:480-522).
import type { Lesson } from './lesson';

export type MediaKind = 'none' | 'audio' | 'video' | 'youtube-audio';

export function usableMediaUrl(lesson: Pick<Lesson, 'videoUrl'>): string | null {
	const raw = lesson.videoUrl?.trim();
	if (!raw) return null;
	const lower = raw.toLowerCase();
	if (lower === 'null' || lower === 'undefined' || lower === 'none') return null;
	return raw;
}

const READING_TYPES = new Set(['text', 'book', 'story', 'article', 'reading', 'graded_reader']);

export function isYouTubeUrl(url: string): boolean {
	const lower = url.toLowerCase().split('?')[0];
	return lower.includes('youtube.com') || lower.includes('youtu.be');
}

export function determineMediaKind(lesson: Pick<Lesson, 'videoUrl' | 'type' | 'id'>): MediaKind {
	const url = usableMediaUrl(lesson);
	if (url === null) return 'none';
	const type = lesson.type.trim().toLowerCase();
	// Explicit reading types win over stale media fields.
	if (READING_TYPES.has(type)) return 'none';

	const lowerUrl = url.toLowerCase().split('?')[0];
	const yt = lowerUrl.includes('youtube.com') || lowerUrl.includes('youtu.be');

	if (lesson.id.startsWith('yt_audio_') || (yt && type === 'audio')) return 'youtube-audio';
	if (type === 'audio') return 'audio';
	if (type === 'video') return 'video';
	if (/\.(mp3|wav|m4a|aac|flac|ogg|opus)$/.test(lowerUrl)) return 'audio';
	if (yt || /\.(mp4|mov|m4v|webm|mkv|avi)$/.test(lowerUrl)) return 'video';
	return 'none';
}

/** `_initializeYoutubePlayer`: video id from the lesson id prefix, else from the URL. */
export function youtubeIdForLesson(lesson: Pick<Lesson, 'id'>, url: string, fromUrl: (u: string) => string | null): string | null {
	let id: string | null = null;
	if (lesson.id.startsWith('yt_audio_')) id = lesson.id.replaceAll('yt_audio_', '');
	else if (lesson.id.startsWith('yt_')) id = lesson.id.replaceAll('yt_', '');
	if (!id) id = fromUrl(url);
	return id;
}

/** LessonModel.isPodcast. */
export function isPodcast(lesson: { userId: string; source: string; metadata: Record<string, unknown> }): boolean {
	return lesson.userId === 'system_podcast' || lesson.source === 'podcast_rss' || lesson.metadata.contentType === 'podcast';
}

/** LessonModel.hasDirectAudioUrl: an audio lesson on an http(s) URL that is not YouTube. */
export function hasDirectAudioUrl(lesson: { type: string; videoUrl: string | null }): boolean {
	if (lesson.type !== 'audio') return false;
	let url: URL;
	try {
		url = new URL(lesson.videoUrl ?? '');
	} catch {
		return false;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
	const host = url.hostname.toLowerCase();
	return host !== 'youtu.be' && host !== 'youtube.com' && !host.endsWith('.youtube.com');
}
