// Type-to-filter for the language pickers: matches the shown name, the English name and the code, ignoring case and accents;
// names that start with the text come before names that only contain it.
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function filterLanguages(list: ReadonlyArray<readonly [string, string]>, query: string, shownName: (english: string) => string = (n) => n): Array<readonly [string, string]> {
	const q = fold(query);
	if (!q) return [...list];
	const hits: Array<{ entry: readonly [string, string]; rank: number }> = [];
	for (const entry of list) {
		const names = [fold(shownName(entry[1])), fold(entry[1])];
		const rank = names.some((n) => n.startsWith(q)) ? 0 : fold(entry[0]) === q ? 1 : names.some((n) => n.includes(q)) ? 2 : -1;
		if (rank >= 0) hits.push({ entry, rank });
	}
	return hits.sort((a, b) => a.rank - b.rank).map((h) => h.entry);
}
