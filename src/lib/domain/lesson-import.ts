// The user's lesson import (packages/shared_ui/lib/widgets/lesson/lesson_import_dialog.dart, its web branch): a YouTube link with
// subtitles, an article link (text fetched by the web-tools `article` action) or pasted text, saved as Flutter's LessonModel.toMap.
import type { TranscriptLine } from './transcript';

export type ImportSource = 'youtube' | 'article';

/** `_extractYouTubeId`: watch?v=, youtu.be/, shorts/, embed/ and live/ links. */
export function youTubeId(url: string): string | null {
	const m = url.trim().match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/i);
	return m ? m[1] : null;
}

/** `_onUrlSubmitted`: a link containing youtube.com or youtu.be is a video, any other http(s) link an article. */
export function linkSource(raw: string): ImportSource | null {
	const url = raw.trim();
	if (!url) return null;
	if (url.includes('youtube.com') || url.includes('youtu.be')) return 'youtube';
	if (url.startsWith('http://') || url.startsWith('https://')) return 'article';
	return null;
}

export const youTubeThumbnail = (id: string) => `https://img.youtube.com/vi/${id}/hqdefault.jpg`;

/** `_onPasteChanged`: the first non-empty line becomes the title when the title is still empty. */
export function firstLine(text: string): string {
	return (
		text
			.split('\n')
			.map((l) => l.trim())
			.find((l) => l !== '') ?? ''
	);
}

/** LessonService.splitIntoSentences. */
export function splitIntoSentences(text: string): string[] {
	return text
		.split(/(?<=[.!?])\s+/)
		.map((s) => s.trim())
		.filter((s) => s !== '');
}

function srtTime(seconds: number): string {
	const ms = Math.max(0, Math.round(seconds * 1000));
	const p = (n: number, w = 2) => String(n).padStart(w, '0');
	return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
}

/** Automatic captions (web-tools `captions`) as SRT text, so they land in the editable subtitles box as Flutter's fetched file does. */
export function toSrt(lines: TranscriptLine[]): string {
	return lines.map((l, i) => `${i + 1}\n${srtTime(l.start)} --> ${srtTime(l.end)}\n${l.text}`).join('\n\n');
}

/** Flutter web ids are DateTime.now().microsecondsSinceEpoch as a string. */
export const importLessonId = (now = Date.now(), jitter = Math.floor(Math.random() * 1000)) => String(now * 1000 + jitter);

export interface ImportLessonInput {
	id: string;
	userId: string;
	title: string;
	language: string;
	content: string;
	transcript: TranscriptLine[];
	type: 'text' | 'video';
	videoUrl: string | null;
	imageUrl: string | null;
	now: Date;
}

/** LessonModel(...).toMap() exactly as the import dialog builds it (defaults from lesson_model.dart; isLocal false for links and text on the web). */
export function buildImportLessonDoc(o: ImportLessonInput): Record<string, unknown> {
	return {
		id: o.id,
		userId: o.userId,
		title: o.title,
		language: o.language,
		content: o.content,
		sentences: splitIntoSentences(o.content),
		transcript: o.transcript.map((l) => ({ text: l.text, start: l.start, end: l.end })),
		createdAt: o.now.toISOString(),
		progress: 0,
		imageUrl: o.imageUrl,
		isFavorite: false,
		type: o.type,
		originality: 'original',
		difficulty: 'intermediate',
		genre: 'general',
		source: 'system',
		originalAuthorId: null,
		isPublic: false,
		isPublished: false,
		tags: [],
		likes: 0,
		views: 0,
		commentCount: 0,
		metadata: {},
		seriesId: null,
		seriesTitle: null,
		seriesIndex: null,
		videoUrl: o.videoUrl,
		subtitleUrl: null,
		isLocal: false
	};
}
