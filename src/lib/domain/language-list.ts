// The language list the onboarding and the home's language picker share: the first 13 stay in app order, the rest are alphabetical.
import { AVAILABLE_LANGUAGES } from './language-data';

const PRIORITY = 13;
export const SORTED_LANGUAGES: ReadonlyArray<readonly [code: string, name: string]> = [
	...AVAILABLE_LANGUAGES.slice(0, PRIORITY),
	...AVAILABLE_LANGUAGES.slice(PRIORITY).sort((a, b) => a[1].localeCompare(b[1]))
];

/** LanguageSelectorSheet._filteredLanguages: the name or the code contains the query; `exclude` (the native language) is left out. */
export function searchLanguages(query: string, exclude?: string | null): Array<readonly [string, string]> {
	const q = query.trim().toLowerCase();
	return SORTED_LANGUAGES.filter(([code, name]) => code !== (exclude ?? '').toLowerCase() && (q === '' || name.toLowerCase().includes(q) || code.includes(q)));
}
