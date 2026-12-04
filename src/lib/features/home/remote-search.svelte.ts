// The Firestore half of the lesson searches, loaded on the first query only. One instance per search box: it waits for the typing
// to pause, asks for the lessons, and drops an answer that is no longer for the latest query.
import { toCard, type LessonCard } from '$lib/domain/card';
import { parseLesson } from '$lib/domain/lesson';
import { isEmptyCatalogVideo, remoteKeyword } from '$lib/domain/lesson-search';
import { getBackend } from '$lib/firebase/backend';

export const SEARCH_DELAY_MS = 300;

export function createRemoteSearch(delay = SEARCH_DELAY_MS) {
	let cards = $state.raw<LessonCard[]>([]);
	let pending = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let latest = 0;
	let last = '';
	return {
		get cards() {
			return cards;
		},
		get pending() {
			return pending;
		},
		/** Call whenever the query or its local hit count changes. */
		update(query: string, localCount: number) {
			const mine = ++latest;
			clearTimeout(timer);
			const keyword = remoteKeyword(query, localCount);
			if (keyword === null) {
				cards = [];
				last = '';
				pending = false;
				return;
			}
			if (keyword !== last) cards = []; // the earlier query's lessons are not this query's
			last = keyword;
			pending = true;
			timer = setTimeout(async () => {
				let found: LessonCard[] = [];
				try {
					const docs = await (await getBackend()).searchSystemLessons(keyword);
					found = docs.map((d) => parseLesson(d.data, d.id)).filter((l) => !isEmptyCatalogVideo(l)).map((l) => toCard(l, l.userId));
				} catch {
					// a failed search leaves the local results, as in Flutter
				}
				if (mine !== latest) return;
				cards = found;
				pending = false;
			}, delay);
		},
		dispose() {
			latest++;
			clearTimeout(timer);
		}
	};
}
export type RemoteSearch = ReturnType<typeof createRemoteSearch>;
