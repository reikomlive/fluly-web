// The extra rows of the Home (home_lesson_content.dart): up to four genre rows from GenreConstants.categoryMap, and a row for each
// kind of course lesson. The catalog build writes a page set per facet (`genre/<key>`, `course/<type>`: head.json, 1.json, ...) and
// lists them in the manifest, so a row downloads only its own lessons.
import type { LessonCard } from './card';
import { GENRE_CATEGORIES } from './home-filters';

/** Genre rows are built from the lessons of these owners (_LessonBuckets.byGenre). */
const GENRE_OWNERS = new Set(['system', 'system_native', 'system_course']);
const GENRE_KEYS = new Set(GENRE_CATEGORIES.map(([, key]) => key));
/** _buildCourseSectionFactories: the course lesson types that get a row, with the row's title. */
export const COURSE_ROWS: ReadonlyArray<readonly [title: string, type: string]> = [['Stories', 'story'], ['News', 'news'], ['Bites', 'bite'], ['Grammar Tips', 'grammar']];
const COURSE_TYPES = new Set(COURSE_ROWS.map(([, type]) => type));
export const MAX_GENRE_ROWS = 4;

/** The facets a card belongs to. */
export function facetsOfCard(c: Pick<LessonCard, 'owner' | 'genre' | 'type'>): string[] {
	const out: string[] = [];
	const genre = c.genre.trim().toLowerCase();
	if (GENRE_OWNERS.has(c.owner) && GENRE_KEYS.has(genre)) out.push(`genre/${genre}`);
	if (c.owner === 'system_course' && COURSE_TYPES.has(c.type)) out.push(`course/${c.type}`);
	return out;
}

type Facets = Record<string, { count: number; pages: number }> | undefined;

/** The genre rows of a language: the first four categories, in the app's order, that have lessons. */
export function genreRows(facets: Facets): Array<{ title: string; facet: string }> {
	return GENRE_CATEGORIES.filter(([, key]) => (facets?.[`genre/${key}`]?.count ?? 0) > 0)
		.slice(0, MAX_GENRE_ROWS)
		.map(([title, key]) => ({ title, facet: `genre/${key}` }));
}

/** The course rows of a language: Stories, News, Bites and Grammar Tips, those that have lessons. */
export function courseRows(facets: Facets): Array<{ title: string; facet: string }> {
	return COURSE_ROWS.filter(([, type]) => (facets?.[`course/${type}`]?.count ?? 0) > 0).map(([title, type]) => ({ title, facet: `course/${type}` }));
}
