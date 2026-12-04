// The home feed filters: filterLessons (screens/home/home_screen.dart) and the options of showHomeFiltersSheet (widgets/home_filter_bar.dart).
// GenreConstants.categoryMap (constants/genre_constants.dart): display name to genre key.
import type { LessonCard } from './card';

export const GENRE_CATEGORIES: ReadonlyArray<readonly [name: string, key: string]> = [
	['Science & Knowledge', 'science'], ['History', 'history'], ['Tech & Innovation', 'tech'], ['News & Info', 'news'], ['Daily Life Vlogs', 'vlog'],
	['Travel & Escape', 'travel'], ['True Crime', 'crime'], ['Cinema & Movies', 'cinema'], ['Arts & Culture', 'culture'], ['Environment', 'environment'],
	['Learn & Revise', 'education'], ['Documentaries', 'documentary'], ['Biographies', 'biography'], ['Philosophy & Ideas', 'philosophy'], ['Health & Wellness', 'health'],
	['Humor', 'comedy'], ['Society', 'society'], ['Books & Literature', 'literature'], ['Music', 'music'], ['Fiction & Stories', 'fiction']
];
export const CONTENT_TYPES = ['All', 'Videos', 'Audio', 'Text'] as const;
export const LEVEL_OPTIONS = ['All', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export const DIFFICULTY_OPTIONS = ['All', 'beginner', 'intermediate', 'advanced'] as const;
export const SORT_OPTIONS = ['Newest', 'Oldest'] as const;

export interface HomeFilters {
	global: string;
	difficulty: string;
	genre: string;
	sort: string;
	level: string;
}
export const DEFAULT_FILTERS: HomeFilters = { global: 'All', difficulty: 'All', genre: 'All', sort: 'Newest', level: 'All' };
/** Sort alone is not a filter: the feed keeps its normal layout until a real filter is chosen. */
export const isFiltering = (f: HomeFilters): boolean => f.global !== 'All' || f.difficulty !== 'All' || f.genre !== 'All' || f.level !== 'All';

const time = (c: LessonCard): number => (c.createdAt ? Date.parse(c.createdAt) || 0 : 0);

/** The difficulty, genre (by key or by display name) and CEFR level tests (A = beginner, B = intermediate, C = advanced) shared by the home filters and the Recommended videos screen. */
export function matchesFacets(l: Pick<LessonCard, 'difficulty' | 'genre'>, f: Pick<HomeFilters, 'difficulty' | 'genre' | 'level'>): boolean {
	if (f.difficulty !== 'All' && l.difficulty.toLowerCase() !== f.difficulty.toLowerCase()) return false;
	if (f.genre !== 'All') {
		const lessonGenre = l.genre.trim().toLowerCase();
		const key = f.genre.toLowerCase();
		let matches = lessonGenre === key;
		if (!matches) matches = GENRE_CATEGORIES.some(([name, k]) => k.toLowerCase() === key && lessonGenre === name.toLowerCase());
		if (!matches) return false;
	}
	if (f.level !== 'All') {
		const lv = f.level.toLowerCase();
		const target = lv.includes('a1') || lv.includes('a2') ? 'beginner' : lv.includes('b1') || lv.includes('b2') ? 'intermediate' : 'advanced';
		if (l.difficulty.toLowerCase() !== target) return false;
	}
	return true;
}

/** filterLessons: type, difficulty, genre, CEFR level, then newest or oldest first. */
export function filterLessons(lessons: readonly LessonCard[], f: HomeFilters): LessonCard[] {
	const out = lessons.filter((l) => {
		if (f.global === 'Videos' && l.type !== 'video' && l.type !== 'video_native') return false;
		if (f.global === 'Audio' && l.type !== 'audio') return false;
		if (f.global === 'Text' && l.type !== 'text') return false;
		return matchesFacets(l, f);
	});
	return out.sort(f.sort === 'Newest' ? (a, b) => time(b) - time(a) : (a, b) => time(a) - time(b));
}

export const capitalize = (s: string): string => (s === '' ? s : s[0].toUpperCase() + s.slice(1));

/** The home's search (LibrarySearchDelegate over the loaded lessons): every word of the query is in the title, series, genre or a tag. */
export function searchLessons(lessons: readonly LessonCard[], query: string): LessonCard[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (words.length === 0) return [];
	return lessons.filter((l) => {
		const hay = [l.title, l.seriesTitle ?? '', l.genre, ...l.tags].join(' ').toLowerCase();
		return words.every((w) => hay.includes(w));
	});
}
