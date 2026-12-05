// What a text card without lesson text shows instead of the start of the text (the Firestore snapshot keeps no text): the data the card
// already has, as a learner reads it: the topic, the level with its band, the genre, a few tags, how long the text is.
import type { LessonCard } from './card';

export type LevelBand = 'Beginner' | 'Intermediate' | 'Advanced';

/**
 * Reading speed behind "N min read": 150 words a minute. Native readers manage about 240, a learner reading a text in the language
 * they study is slower, so the minutes are never understated for the first levels.
 */
export const READING_WPM = 150;

const CEFR = /^([ABC][12])$/i;
const BAND_OF_CEFR: Record<string, LevelBand> = { A1: 'Beginner', A2: 'Beginner', B1: 'Intermediate', B2: 'Intermediate', C1: 'Advanced', C2: 'Advanced' };
const BAND_OF_WORD: Record<string, LevelBand> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };

/** The CEFR code (A1 ... C2, upper case) and the band of a lesson's `difficulty` ("A1", "intermediate"); null where it is not one. */
export function levelOf(difficulty: string): { code: string | null; band: LevelBand | null } {
	const d = difficulty.trim();
	if (CEFR.test(d)) return { code: d.toUpperCase(), band: BAND_OF_CEFR[d.toUpperCase()] };
	return { code: null, band: BAND_OF_WORD[d.toLowerCase()] ?? null };
}

/** "daily_life" to "Daily life", "short-story" to "Short story". */
export function humanize(key: string): string {
	const s = key.replace(/[_\-\s]+/g, ' ').trim().toLowerCase();
	return s === '' ? '' : s.charAt(0).toUpperCase() + s.slice(1);
}

/** Whole minutes to read `words` words, at least one; null without a word count. */
export function readMinutes(words: number | undefined): number | null {
	return words && words > 0 ? Math.max(1, Math.round(words / READING_WPM)) : null;
}

/** Tags worth a chip: humanised, without repeats, without the genre again, at most `max`. */
export function chipTags(tags: readonly string[], genre: string, max = 3): string[] {
	const seen = new Set([humanize(genre).toLowerCase()]);
	const out: string[] = [];
	for (const raw of tags) {
		const tag = humanize(raw);
		if (tag === '' || seen.has(tag.toLowerCase())) continue;
		seen.add(tag.toLowerCase());
		out.push(tag);
		if (out.length === max) break;
	}
	return out;
}

/** A text card with no lesson text of its own: its preview is only the topic, or nothing. */
export function isInfoCard(c: Pick<LessonCard, 'text' | 'preview' | 'previewKind'>): boolean {
	return !c.text && (c.previewKind === 'topic' || !c.preview);
}

export interface CardInfo {
	topic: string;
	code: string | null;
	band: LevelBand | null;
	genre: string;
	tags: string[];
	words: number | null;
	minutes: number | null;
	part: number | null;
}

export function cardInfo(c: LessonCard): CardInfo {
	const { code, band } = levelOf(c.difficulty);
	return {
		topic: c.previewKind === 'topic' ? (c.preview ?? '') : '',
		code,
		band,
		genre: humanize(c.genre),
		tags: chipTags(c.tags, c.genre),
		words: c.words && c.words > 0 ? c.words : null,
		minutes: readMinutes(c.words),
		part: c.seriesId && c.seriesIndex != null ? c.seriesIndex : null
	};
}
