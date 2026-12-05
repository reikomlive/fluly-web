// The Tatoeba translation of one sentence (ContentController: metadata['nativeTranslations'][i] for smart chunk i, when not empty).
// The pair file holds translations in one language only (the native language the playlist was built for): for another native language
// there is none, and the reader asks the translators as for any lesson.
import { getLangCode } from './language';

export function tatoebaTranslation(source: { lang: string; items: string[] } | undefined, native: string, index: number): string | null {
	if (!source || index < 0 || getLangCode(source.lang) !== getLangCode(native)) return null;
	const t = (source.items[index] ?? '').trim();
	return t === '' ? null : t;
}
