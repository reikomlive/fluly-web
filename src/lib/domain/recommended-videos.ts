// The "See all" screen of Recommended videos (RecommendedVideosScreen._filterVideos in recommended_videos_section.dart):
// each video once, without today's, searched over the title, genre, series title and tags, filtered by difficulty, genre and
// CEFR level, and ordered Recommended (the ranking as it is), Newest or Oldest.
import type { LessonCard } from './card';
import { matchesFacets } from './home-filters';
import { uniqueVideos } from './video-identity';

export const VIDEO_SORTS = ['Recommended', 'Newest', 'Oldest'] as const;
export type VideoSort = (typeof VIDEO_SORTS)[number];

export interface VideoFilters {
	query: string;
	difficulty: string;
	genre: string;
	level: string;
	sort: VideoSort;
}
export const DEFAULT_VIDEO_FILTERS: VideoFilters = { query: '', difficulty: 'All', genre: 'All', level: 'All', sort: 'Recommended' };

/** _hasActiveFilters: a search or a facet narrows the list (the sort alone does not), and then no more recommendations are requested. */
export const hasActiveVideoFilters = (f: VideoFilters): boolean => f.query.trim() !== '' || f.difficulty !== 'All' || f.genre !== 'All' || f.level !== 'All';

const time = (c: LessonCard): number => (c.createdAt ? Date.parse(c.createdAt) || 0 : 0);

export function filterRecommendedVideos(source: Iterable<LessonCard>, f: VideoFilters, excludedIdentity: string | null = null): LessonCard[] {
	const query = f.query.trim().toLowerCase();
	const videos = uniqueVideos(source, excludedIdentity).filter((l) => {
		if (!matchesFacets(l, f)) return false;
		if (query === '') return true;
		return l.title.toLowerCase().includes(query) || l.genre.toLowerCase().includes(query) || (l.seriesTitle?.toLowerCase().includes(query) ?? false) || l.tags.some((tag) => tag.toLowerCase().includes(query));
	});
	if (f.sort === 'Newest') videos.sort((a, b) => time(b) - time(a));
	else if (f.sort === 'Oldest') videos.sort((a, b) => time(a) - time(b));
	return videos;
}
