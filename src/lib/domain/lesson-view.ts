// The slim, serialisable shape the lesson page needs (keeps the hydration payload small:
// the page ships each sentence once, never the raw transcript + sentences + content again).
import { canonicalLessonLanguage, isRTL } from './language';
import { type Lesson, smartChunks } from './lesson';
import { type MediaKind, determineMediaKind, usableMediaUrl } from './media';

export interface LessonView {
	id: string;
	title: string;
	/** Raw `lesson.language` (written to vocabulary docs exactly as Flutter does). */
	language: string;
	/** Canonical code used for TTS, tokenisation and vocabulary matching. */
	lang: string;
	dir: 'ltr' | 'rtl';
	type: string;
	difficulty: string;
	genre: string;
	seriesTitle: string | null;
	/** Lesson tags (interest signals only). */
	tags?: string[];
	imageUrl: string | null;
	mediaUrl: string | null;
	mediaKind: MediaKind;
	chunks: string[];
	/** Start seconds per chunk (only when the lesson has a transcript). */
	starts: number[] | null;
	ends: number[] | null;
	durationSeconds: number | null;
	description: string;
}

export function toLessonView(lesson: Lesson): LessonView {
	const chunks = smartChunks(lesson);
	const timed = lesson.transcript.length > 0;
	const duration = lesson.metadata.durationSeconds;
	const plain = chunks.join(' ').replace(/\s+/g, ' ').trim();
	return {
		id: lesson.id,
		title: lesson.title,
		language: lesson.language,
		lang: canonicalLessonLanguage(lesson.language),
		dir: isRTL(lesson.language) ? 'rtl' : 'ltr',
		type: lesson.type,
		difficulty: lesson.difficulty,
		genre: lesson.genre,
		seriesTitle: lesson.seriesTitle,
		tags: lesson.tags,
		imageUrl: lesson.imageUrl && /^https?:\/\//i.test(lesson.imageUrl) ? lesson.imageUrl : null,
		mediaUrl: usableMediaUrl(lesson),
		mediaKind: determineMediaKind(lesson),
		chunks,
		starts: timed ? lesson.transcript.map((t) => t.start) : null,
		ends: timed ? lesson.transcript.map((t) => t.end) : null,
		durationSeconds: typeof duration === 'number' ? duration : null,
		description: plain.length > 160 ? plain.slice(0, 157).trimEnd() + '...' : plain
	};
}
