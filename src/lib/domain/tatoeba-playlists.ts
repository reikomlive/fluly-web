// The Tatoeba "representative" playlists of the Home: TatoebaPlaylistFactory (packages/shared_ui/lib/services/tatoeba/tatoeba_playlist_factory.dart),
// TatoebaSentenceDifficulty (tatoeba_sentence_difficulty.dart) and LessonRepository.fetchTatoebaPlaylists. The pair file of the learner's native and
// target language is read line by line; each target sentence is classified (beginner / intermediate / advanced); each band keeps its first
// pageSize * maxParts sentences and is cut into episodes ("Part N"). The first episode of a band is the card of the Guided Courses tab.
// Flutter reads the pair file the person downloaded; here scripts/build-tatoeba-playlists.ts reads the same release file once, at build time,
// and writes the kept sentences (static/tatoeba/playlists/<native>_<target>.json); the browser cuts them into episodes with this module.
import { getLangCode, usesNoSpaces } from './language';
import { AVAILABLE_LANGUAGES } from './language-data';
import { languageFlag } from './flags';
import type { Lesson } from './lesson';
import { toTatoebaCode, type PairRow } from './tatoeba';

export type TatoebaBand = 'beginner' | 'intermediate' | 'advanced';
export const BANDS: readonly TatoebaBand[] = ['beginner', 'intermediate', 'advanced'];

/** TatoebaDifficultyThresholds. */
export const BEGINNER_MAX_UNITS = 6;
export const INTERMEDIATE_MAX_UNITS = 14;
const PAGE_SIZE: Record<TatoebaBand, number> = { beginner: 15, intermediate: 14, advanced: 12 };
const MAX_PARTS: Record<TatoebaBand, number> = { beginner: 12, intermediate: 10, advanced: 8 };
const UNIT_COUNT_WEIGHT = 0.55;
const AVG_TOKEN_LENGTH_WEIGHT = 0.3;
const PUNCTUATION_DENSITY_WEIGHT = 0.15;
const EASY_AVG_TOKEN_LENGTH = 4.5;
const HARD_AVG_TOKEN_LENGTH = 7.0;
const EASY_PUNCTUATION_DENSITY = 0.05;
const HARD_PUNCTUATION_DENSITY = 0.15;

/** The most sentences a band keeps (the native isolate's `limits`: pageSize * maxParts). */
export const bandLimit = (band: TatoebaBand): number => PAGE_SIZE[band] * MAX_PARTS[band];

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const PUNCTUATION = /[^\p{L}\p{N}\s]/u;

/** LanguageHelper.measureTextLength. */
const measure = (text: string, lang: string): number => (usesNoSpaces(text, lang) ? text.length : text.split(' ').length);

/** TatoebaSentenceDifficulty._compositeScore: 0 (easy) to 1 (hard). */
function compositeScore(sentence: string, lang: string): number {
	const units = measure(sentence, lang);
	const noSpaces = usesNoSpaces(sentence, lang);
	const unitScore = clamp(units / (INTERMEDIATE_MAX_UNITS * 1.5), 0, 1);
	let avgLen = 0;
	if (!noSpaces) {
		const tokens = sentence.trim().split(/\s+/);
		if (tokens.length > 0) avgLen = tokens.reduce((s, t) => s + t.length, 0) / tokens.length;
	} else {
		avgLen = clamp(sentence.length / 5, 1, 10);
	}
	const avgLenScore = clamp((avgLen - EASY_AVG_TOKEN_LENGTH) / (HARD_AVG_TOKEN_LENGTH - EASY_AVG_TOKEN_LENGTH), 0, 1);
	const total = sentence.length;
	// Dart's `split('')` walks UTF-16 code units, as `String.split('')` does here.
	const punct = sentence.split('').filter((c) => PUNCTUATION.test(c)).length;
	const density = total === 0 ? 0 : punct / total;
	const punctScore = clamp((density - EASY_PUNCTUATION_DENSITY) / (HARD_PUNCTUATION_DENSITY - EASY_PUNCTUATION_DENSITY), 0, 1);
	return unitScore * UNIT_COUNT_WEIGHT + avgLenScore * AVG_TOKEN_LENGTH_WEIGHT + punctScore * PUNCTUATION_DENSITY_WEIGHT;
}

/** TatoebaSentenceDifficulty.classify. */
export function classifySentence(sentence: string, targetLang: string): TatoebaBand {
	if (sentence.trim() === '') return 'beginner';
	const score = compositeScore(sentence, targetLang);
	const cap = INTERMEDIATE_MAX_UNITS * 1.5;
	if (score <= BEGINNER_MAX_UNITS / cap) return 'beginner';
	if (score <= INTERMEDIATE_MAX_UNITS / cap) return 'intermediate';
	return 'advanced';
}

/** One kept sentence: [target sentence, native translation]. */
export type KeptPair = [target: string, native: string];
export type Buckets = Record<TatoebaBand, KeptPair[]>;
export const emptyBuckets = (): Buckets => ({ beginner: [], intermediate: [], advanced: [] });
export const bucketsFull = (b: Buckets): boolean => BANDS.every((band) => b[band].length >= bandLimit(band));

/**
 * TatoebaPlaylistFactory._bucketPair with the band limits: a row whose second sentence is empty is skipped; the target is the side whose
 * language is the target's Tatoeba code (second column first, then the first); another row is skipped. Returns the band, or null when skipped or full.
 */
export function bucketRow(row: PairRow, buckets: Buckets, target: string): TatoebaBand | null {
	const [, text1, lang1, , text2, lang2] = row;
	if (text2.trim() === '') return null;
	const targetCode = toTatoebaCode(target);
	let t: string;
	let n: string;
	if (lang2 === targetCode) {
		t = text2.trim();
		n = text1.trim();
	} else if (lang1 === targetCode) {
		t = text1.trim();
		n = text2.trim();
	} else {
		return null;
	}
	if (t === '') return null;
	const band = classifySentence(t, target);
	if (buckets[band].length >= bandLimit(band)) return null;
	buckets[band].push([t, n]);
	return band;
}

/** The file written for a pair of languages: what each band kept, in the pair file's order. */
export interface PlaylistFile {
	beginner: KeptPair[];
	intermediate: KeptPair[];
	advanced: KeptPair[];
}

/** static/tatoeba/playlists/<native>_<target>.json (app language codes, not Tatoeba's). */
export const playlistFileUrl = (native: string, target: string): string => `/tatoeba/playlists/${getLangCode(native)}_${getLangCode(target)}.json`;

const label = (band: TatoebaBand): string => band[0].toUpperCase() + band.slice(1);
const EN_DASH = String.fromCharCode(0x2013);
export const TATOEBA_CREATED_AT = '2024-01-01T00:00:00.000Z';
export const tatoebaSeriesId = (target: string, band: TatoebaBand): string => `tatoeba_${target}_${band}`;
/** `tatoeba_<lang>_<band>_part<N>` to its parts, or null for any other id. */
export function parseTatoebaId(id: string): { target: string; band: TatoebaBand; part: number } | null {
	const m = /^tatoeba_([a-z0-9-]+)_(beginner|intermediate|advanced)_part(\d+)$/.exec(id);
	return m ? { target: m[1], band: m[2] as TatoebaBand, part: Number(m[3]) } : null;
}

export interface TatoebaPlaylist {
	band: TatoebaBand;
	/** The episodes of the playlist; the first is the card. */
	episodes: Lesson[];
}

/** TatoebaPlaylistFactory._buildPlaylist / _pairsToLesson for every band that kept sentences (beginner, intermediate, advanced order). */
export function buildPlaylists(file: Partial<PlaylistFile>, native: string, targetInput: string): TatoebaPlaylist[] {
	const target = getLangCode(targetInput);
	const out: TatoebaPlaylist[] = [];
	const langName = AVAILABLE_LANGUAGES.find(([c]) => c === target)?.[1] ?? 'English';
	const flag = languageFlag(target);
	for (const band of BANDS) {
		const pairs = file[band] ?? [];
		if (pairs.length === 0) continue;
		const pageSize = PAGE_SIZE[band];
		const parts = clamp(Math.ceil(pairs.length / pageSize), 1, MAX_PARTS[band]);
		const seriesId = tatoebaSeriesId(target, band);
		const seriesTitle = `${flag} ${langName} ${label(band)} Sentences`;
		const episodes: Lesson[] = [];
		for (let part = 1; part <= parts; part++) {
			const slice = pairs.slice((part - 1) * pageSize, part * pageSize);
			const sentences = slice.map(([t]) => t);
			episodes.push({
				id: `tatoeba_${target}_${band}_part${part}`,
				userId: 'system',
				title: `${flag} ${langName} ${label(band)} ${EN_DASH} Part ${part}`,
				language: target,
				content: sentences.join('\n\n'),
				sentences,
				transcript: [],
				tags: ['tatoeba', 'sentences'],
				createdAt: TATOEBA_CREATED_AT,
				createdAtKind: 'timestamp',
				progress: 0,
				imageUrl: null,
				isFavorite: false,
				type: 'text',
				originality: 'original',
				difficulty: band,
				genre: 'sentence_practice',
				source: 'tatoeba',
				originalAuthorId: null,
				isPublic: false,
				isPublished: false,
				likes: 0,
				views: 0,
				commentCount: 0,
				metadata: { nativeLang: native, targetLang: target, pairCount: slice.length, difficultyBand: band, nativeTranslations: slice.map(([, n]) => n) },
				seriesId,
				seriesTitle,
				seriesIndex: part,
				videoUrl: null,
				subtitleUrl: null,
				isLocal: true
			});
		}
		out.push({ band, episodes });
	}
	return out;
}

/** A card of a Tatoeba playlist episode (what GuidedCoursesSection builds a TextLessonCard for: `lesson.source == 'tatoeba'`). */
export const isTatoebaCard = (c: { id: string; genre: string }): boolean => c.genre === 'sentence_practice' && parseTatoebaId(c.id) !== null;
