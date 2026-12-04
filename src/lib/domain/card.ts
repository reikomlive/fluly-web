// Light lesson cards: what the home and library screens list. Built at build time from the bundled catalog
// (scripts/lib/catalog-builder.ts writes static/catalog/cards/<lang>.json) and from Firestore lessons in the browser.
import type { Lesson } from './lesson';
import { dartString, parseTier, type RecLesson } from './recommendation';
import { determineMediaKind } from './media';

export interface LessonCard {
	id: string;
	title: string;
	language: string;
	type: string;
	/** Catalog owner marker (system_course, system_podcast, system_storybooks, ...) or the Firestore userId. */
	owner: string;
	imageUrl: string | null;
	difficulty: string;
	genre: string;
	seriesId: string | null;
	seriesTitle: string | null;
	seriesIndex: number | null;
	tags: string[];
	durationSeconds: number | null;
	createdAt: string | null;
	createdAtKind: 'timestamp' | 'string' | 'missing';
	mediaKind: 'none' | 'audio' | 'video' | 'youtube-audio';
	/** Only on cards built from a signed-in person's Firestore lessons (see own-lessons.ts). */
	isFavorite?: boolean;
	isPublic?: boolean;
	isLocal?: boolean;
	originalAuthorId?: string | null;
	/** Speaking speed of a native video (metadata.speechRateWpm): the recommender holds back fast media from the first two levels. */
	speechRateWpm?: number;
	/** metadata.cefrRange (e.g. "A1-A2"), only when `difficulty` does not parse into a tier: RecommendationEngine._lessonTier falls back to it. */
	cefrRange?: string;
	/**
	 * The metadata values as the recommender's topic and goal text (lower case, capped at META_TEXT_MAX). Only on the cards of all.json,
	 * pool.json and on cards built in the browser from Firestore lessons; the section pages leave it out to stay small.
	 */
	metaText?: string;
	/** The whole text, on cards built from Firestore lessons: "% known" and the recommender's coverage read it. */
	text?: string;
}

export const META_TEXT_MAX = 400;
/** `lesson.metadata.values.map((v) => v.toString()).join(' ').toLowerCase()` of RecommendationEngine, cut to META_TEXT_MAX characters. */
export function metaTextOf(metadata: Record<string, unknown>): string {
	return Object.values(metadata).map(dartString).join(' ').toLowerCase().slice(0, META_TEXT_MAX);
}

/** The `cefrRange` fallback, carried only when the difficulty gives no tier and the range does (keeps the card files small). */
export function cefrFallback(lesson: Lesson): { cefrRange?: string } {
	if (parseTier(lesson.difficulty) !== null) return {};
	const range = lesson.metadata.cefrRange;
	if (range == null) return {};
	const text = dartString(range);
	return parseTier(text) === null ? {} : { cefrRange: text };
}

/** `withMeta`: false for the build's section pages and series files, which do not carry the recommender's metadata text. */
export function toCard(lesson: Lesson, owner: string, withMeta = true): LessonCard {
	const dur = lesson.metadata.durationSeconds;
	const rate = Number(lesson.metadata.speechRateWpm);
	return {
		id: lesson.id,
		title: lesson.title,
		language: lesson.language,
		type: lesson.type,
		owner: owner || lesson.userId,
		imageUrl: compactImage(lesson.id, lesson.imageUrl),
		difficulty: lesson.difficulty,
		genre: lesson.genre,
		seriesId: lesson.seriesId,
		seriesTitle: lesson.seriesTitle,
		seriesIndex: lesson.seriesIndex,
		durationSeconds: typeof dur === 'number' ? dur : null,
		createdAt: lesson.createdAt,
		createdAtKind: lesson.createdAtKind,
		mediaKind: determineMediaKind(lesson),
		tags: lesson.tags.slice(0, 3),
		...(lesson.metadata.speechRateWpm != null && String(lesson.metadata.speechRateWpm).trim() !== '' && Number.isFinite(rate) ? { speechRateWpm: rate } : {}),
		...cefrFallback(lesson),
		...(withMeta ? { metaText: metaTextOf(lesson.metadata) } : {})
	};
}

export function toRec(c: LessonCard): RecLesson {
	return {
		id: c.id, title: c.title, genre: c.genre, seriesTitle: c.seriesTitle, tags: c.tags,
		metadata: {
			...(c.durationSeconds === null ? {} : { durationSeconds: c.durationSeconds }),
			...(c.speechRateWpm === undefined ? {} : { speechRateWpm: c.speechRateWpm }),
			...(c.cefrRange === undefined ? {} : { cefrRange: c.cefrRange })
		},
		metaText: c.metaText,
		difficulty: c.difficulty, createdAt: c.createdAt, text: c.text ?? ''
	};
}

/** Content sections of the home screen, by catalog owner marker. */
export type Section = 'guided' | 'audio' | 'stories' | 'native' | 'other';
export const SECTIONS: readonly Section[] = ['guided', 'audio', 'stories', 'native', 'other'];

export interface SectionManifest {
	count: number;
	pages: number;
}
export interface CardManifest {
	language: string;
	total: number;
	pageSize: number;
	sections: Partial<Record<Section, SectionManifest>>;
	/** Genre and course rows of the Home (domain/facets.ts), keyed `genre/<key>` and `course/<type>`; absent when there are none. */
	facets?: Record<string, SectionManifest>;
}
export function sectionOf(c: LessonCard): Section {
	switch (c.owner) {
		case 'system_course':
		case 'system':
		case 'system_generated': // the "Guided Lessons - A1/A2" cards (guided_courses_section.dart)
			return 'guided';
		case 'system_podcast':
		case 'system_librivox': // home_lesson_content.dart buckets by type == audio, which the LibriVox and audiobook lessons are
		case 'system_audiobook':
			return 'audio';
		case 'system_storybooks':
		case 'system_beginner':
		case 'system_gutenberg':
			return 'stories';
		case 'system_native':
			return 'native';
		default:
			return 'other';
	}
}

/** `yt_<id>` / `yt_audio_<id>` lessons use the standard YouTube thumbnail: stored as null, derived by cardImage(). */
function ytThumb(id: string): string | null {
	const m = /^yt_(?:audio_)?([A-Za-z0-9_-]{11})$/.exec(id);
	return m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : null;
}
function compactImage(id: string, url: string | null): string | null {
	if (!url || !/^https?:\/\//i.test(url)) return null;
	return ytThumb(id) === url ? null : url;
}
export function cardImage(c: Pick<LessonCard, 'id' | 'imageUrl'>): string | null {
	return c.imageUrl ?? ytThumb(c.id);
}
