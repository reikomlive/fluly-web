// Light lesson cards: what the home and library screens list. Built at build time from the bundled catalog
// (scripts/lib/catalog-builder.ts writes static/catalog/cards/<lang>.json) and from Firestore lessons in the browser.
import type { Lesson } from './lesson';
import type { RecLesson } from './recommendation';
import { determineMediaKind } from './media';
import { smartChunks } from './lesson';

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
	/** First characters of the text, for the recommendation engine's coverage estimate. Only in the for-you pool. */
	sample?: string;
	/** Only on cards built from a signed-in person's Firestore lessons (see own-lessons.ts). */
	isFavorite?: boolean;
	isPublic?: boolean;
	isLocal?: boolean;
	originalAuthorId?: string | null;
	/** Text to compute "% known" from (own lessons carry it; catalog cards use `sample`). */
	text?: string;
}

export const SAMPLE_CHARS = 100;

export function toCard(lesson: Lesson, owner: string): LessonCard {
	const dur = lesson.metadata.durationSeconds;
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
		tags: lesson.tags.slice(0, 3)
	};
}

/** Pool entries carry a text sample for the recommendation engine. */
export function withSample(card: LessonCard, lesson: Lesson): LessonCard {
	return { ...card, sample: (lesson.content.trim() !== '' ? lesson.content : smartChunks(lesson).join(' ')).slice(0, SAMPLE_CHARS) };
}

export function toRec(c: LessonCard): RecLesson {
	return {
		id: c.id, title: c.title, genre: c.genre, seriesTitle: c.seriesTitle, tags: c.tags,
		metadata: c.durationSeconds === null ? {} : { durationSeconds: c.durationSeconds },
		difficulty: c.difficulty, createdAt: c.createdAt, text: c.sample ?? ''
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
}
export function sectionOf(c: LessonCard): Section {
	switch (c.owner) {
		case 'system_course':
		case 'system':
			return 'guided';
		case 'system_podcast':
			return 'audio';
		case 'system_storybooks':
		case 'system_beginner':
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
