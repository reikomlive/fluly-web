// Light lesson cards: what the home and library screens list. Built at build time from the bundled catalog
// (scripts/lib/catalog-builder.ts writes static/catalog/cards/<lang>.json) and from Firestore lessons in the browser.
import type { Lesson } from './lesson';
import { dartString, parseTier, type RecLesson } from './recommendation';
import { determineMediaKind } from './media';
import { isTatoebaCard } from './tatoeba-id';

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
	/** The start of the lesson's text (previewOf, at most PREVIEW_MAX characters), only on text cards: the text card's preview line. */
	preview?: string;
	/** `topic` when the preview is only the topic the lesson was generated for (no lesson text at hand): the card shows its info layout. */
	previewKind?: 'topic';
	/** Words in the lesson's text (the build's token total, as in all-words.json), on text cards; absent without a count. */
	words?: number;
}

/** Characters of text a card carries (enough to fill the text card, about nine lines; Flutter shows what fits and fades the rest out). */
export const PREVIEW_MAX = 360;

/**
 * The text card's preview: `rawContent.replaceAll('\n', ' ')` of text_lesson_card.dart, whitespace collapsed and cut at the last whole word that
 * fits in `max` characters (text without spaces, like Japanese, is cut at `max`), with an ellipsis when it was cut.
 */
export function previewOf(text: string, max = PREVIEW_MAX): string {
	const flat = text.slice(0, max * 4).replace(/\s+/g, ' ').trim();
	const chars = Array.from(flat);
	if (chars.length <= max && text.length <= max * 4) return flat;
	let cut = chars.slice(0, max).join('');
	if (chars.length > max && chars[max] !== ' ') {
		const space = cut.lastIndexOf(' ');
		if (space > max * 0.5) cut = cut.slice(0, space);
	}
	return cut.trimEnd().replace(/[,;:\-]+$/, '') + '\u2026';
}

/** The text text_lesson_card.dart previews: the content, else the sentences joined, else the transcript's lines. */
export function previewSource(lesson: Pick<Lesson, 'content' | 'sentences' | 'transcript'>): string {
	if (lesson.content.trim() !== '') return lesson.content;
	if (lesson.sentences.length > 0) return lesson.sentences.join(' ');
	return lesson.transcript.map((t) => t.text).join(' ');
}

/**
 * Which cards are Flutter's TextLessonCard (title, the start of the text, "% known") and not the thumbnail VideoLessonCard.
 * The app's rule is `lesson.type == 'text'` (home_lesson_content.dart:112, filtered_generated_list.dart:230, content_search_delegate.dart:149,
 * library_search_delegate.dart:229, library_screen.dart:475, text_lessons_section.dart:214); the Guided row also uses it for the generated
 * lessons and the Tatoeba playlists (guided_courses_section.dart:304,331), and the community row for any lesson that is not a video or
 * audio (community_lessons_preview_section.dart:268, `community`). Beyond the app: a card with no media and no picture has no thumbnail
 * to show (Flutter draws a play icon), so it reads as text too.
 */
export function isTextCard(c: Pick<LessonCard, 'id' | 'type' | 'genre' | 'owner' | 'mediaKind' | 'imageUrl'>, community = false): boolean {
	if (c.type === 'text' || c.owner === 'system_generated' || isTatoebaCard(c)) return true;
	if (c.mediaKind !== 'none') return false;
	if (community) return c.type !== 'video' && c.type !== 'audio';
	return cardImage(c) === null && c.type !== 'video' && c.type !== 'audio';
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

/** What a text card of a lesson with no text shows instead: the topic the lesson was generated for (metadata.topic). */
function topicPreview(lesson: Lesson): string {
	const topic = lesson.metadata.topic;
	return typeof topic === 'string' ? previewOf(topic) : '';
}

/**
 * `withMeta`: false for the build's section pages and series files, which do not carry the recommender's metadata text.
 * `preview`: the stored start of the text of a lesson whose text is not at hand (the Firestore snapshot); a text card without any
 * text falls back to its topic.
 */
export function toCard(lesson: Lesson, owner: string, withMeta = true, preview?: string): LessonCard {
	const card = baseCard(lesson, owner, withMeta);
	if (!isTextCard(card, true)) return card;
	const text = preview ?? previewOf(previewSource(lesson));
	if (text !== '') return { ...card, preview: text };
	const topic = topicPreview(lesson);
	return topic === '' ? card : { ...card, preview: topic, previewKind: 'topic' };
}

function baseCard(lesson: Lesson, owner: string, withMeta: boolean): LessonCard {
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
