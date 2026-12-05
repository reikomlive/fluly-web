// The slim, serialisable shape the lesson page needs (keeps the hydration payload small:
// the page ships each sentence once, never the raw transcript + sentences + content again).
import { canonicalLessonLanguage, isRTL } from './language';
import { type Lesson, smartChunks } from './lesson';
import { type MediaKind, determineMediaKind, hasDirectAudioUrl, isPodcast, usableMediaUrl } from './media';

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
	/** The series the lesson belongs to (only when it has one): the reader loads its episodes from /catalog/series/<lang>/<id>.json. */
	seriesId?: string;
	seriesIndex?: number;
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
	/** A Tatoeba episode: the native translation of each sentence (metadata.nativeTranslations, by sentence index) and the language it is in. */
	nativeTranslations?: { lang: string; items: string[] };
	/** Only for a lesson with no transcript: an SRT/VTT file the reader loads to make timed sentences (reader_screen_web.dart:296-304). */
	subtitleUrl?: string | null;
	description: string;
	/** A podcast episode on direct audio: the raw practice-check metadata (validated by $lib/domain/podcast-study in the reader chunk). */
	podcast?: { approved: unknown; practice: unknown; duration: unknown };
	/** Bundled lessons only: search data computed at build time ($lib/server/lesson-seo). */
	seo?: LessonSeo;
}

export interface LessonSeo {
	title: string;
	description: string;
	languageName: string;
	/** /lessons/<language> (or /lessons), null when the lesson is not in the directory. */
	directory: string | null;
	/** schema.org JSON-LD, already escaped for a script element. */
	jsonLd: string;
}

export const GENERATED_SERIES_TITLE = 'Guided Lessons';

export function toLessonView(lesson: Lesson): LessonView {
	const chunks = smartChunks(lesson);
	const timed = lesson.transcript.length > 0;
	const duration = lesson.metadata.durationSeconds;
	// A generated Guided Lesson is stored without a series; the app stamps its level's series on it (guided_courses_section.dart `generated_<level>`),
	// the catalog calls it system_generated_<level>.
	const generated = !lesson.seriesId && lesson.userId === 'system_generated' && lesson.difficulty.trim() !== '';
	const seriesId = generated ? `system_generated_${lesson.difficulty}` : lesson.seriesId;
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
		seriesTitle: generated ? `${GENERATED_SERIES_TITLE} \u00b7 ${lesson.difficulty}` : lesson.seriesTitle,
		...(seriesId ? { seriesId } : {}),
		...(lesson.seriesIndex !== null ? { seriesIndex: lesson.seriesIndex } : {}),
		tags: lesson.tags,
		imageUrl: lesson.imageUrl && /^https?:\/\//i.test(lesson.imageUrl) ? lesson.imageUrl : null,
		mediaUrl: usableMediaUrl(lesson),
		mediaKind: determineMediaKind(lesson),
		chunks,
		starts: timed ? lesson.transcript.map((t) => t.start) : null,
		ends: timed ? lesson.transcript.map((t) => t.end) : null,
		durationSeconds: typeof duration === 'number' ? duration : null,
		subtitleUrl: !timed && lesson.subtitleUrl && lesson.subtitleUrl.trim() !== '' ? lesson.subtitleUrl.trim() : null,
		...tatoebaTranslations(lesson),
		...(isPodcast(lesson) && hasDirectAudioUrl(lesson)
			? { podcast: { approved: lesson.metadata.comprehensionChecks ?? null, practice: lesson.metadata.practiceChecks ?? null, duration: lesson.metadata.durationSeconds ?? lesson.metadata.audioDurationSeconds ?? lesson.metadata.duration ?? null } }
			: {}),
		description: plain === '' ? fallbackDescription(lesson) : plain.length > 160 ? plain.slice(0, 157).trimEnd() + '...' : plain
	};
}

/** metadata.nativeTranslations / nativeLang of a Tatoeba episode (TatoebaPlaylistFactory), when it has them. */
function tatoebaTranslations(lesson: Lesson): { nativeTranslations?: { lang: string; items: string[] } } {
	const items = lesson.metadata.nativeTranslations;
	const lang = lesson.metadata.nativeLang;
	if (lesson.source !== 'tatoeba' || !Array.isArray(items) || typeof lang !== 'string' || lang === '') return {};
	return { nativeTranslations: { lang, items: items.map((i) => (typeof i === 'string' ? i : String(i ?? ''))) } };
}

/** A lesson with no transcript, sentences or content (some podcasts) still needs a description for previews: title, then series. */
export function fallbackDescription(lesson: Pick<Lesson, 'title' | 'seriesTitle' | 'type'>): string {
	const what = lesson.type === 'video' ? 'Watch' : 'Listen to';
	const series = lesson.seriesTitle && lesson.seriesTitle.trim() !== '' ? `, from the series ${lesson.seriesTitle.trim()}` : '';
	return `${what} "${lesson.title}"${series}, a language lesson on Fluly.`;
}

/** Search engines should only index a lesson that has text on the page: a lesson without any is a thin page. */
export function hasLessonText(lesson: Pick<Lesson, 'transcript' | 'sentences' | 'content' | 'language'>): boolean {
	return smartChunks(lesson).length > 0;
}
