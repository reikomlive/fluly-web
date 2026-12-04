// The rotating tips of the Smart Lesson Finder button (behaviour/fab_behaviour_observer.dart, the home pool and the learning-opportunity
// tips) and their timing rules (smart_lesson_fab.dart). Pure: the view turns a tip into text and an action.
import type { VocabularyItem } from './vocabulary';

/** How long the person must be idle after closing the finder before the first tip. */
export const TIP_INITIAL_DELAY_MS = 40_000;
/** Minimum gap between two tips. */
export const TIP_GLOBAL_COOLDOWN_MS = 4 * 60_000;
/** After a tip was dismissed by hand, how long before it shows again. */
export const TIP_DISMISS_COOLDOWN_MS = 12 * 60_000;
/** Idle time before a pronunciation nudge, and the gap between two. */
export const NUDGE_IDLE_DELAY_MS = 3 * 60_000;
export const NUDGE_COOLDOWN_MS = 10 * 60_000;
/** XP for a pronunciation that scores 0.7 or more. */
export const NUDGE_XP = 8;
export const NUDGE_PASS = 0.7;

export type TipKind = 'review' | 'milestone' | 'find' | 'streak' | 'xp' | 'words';

export interface Tip {
	kind: TipKind;
	/** The numbers the text shows. */
	n: number;
	/** Second number: the milestone's words to go. */
	rest: number;
}

export interface TipInput {
	/** The language's saved words that have a usable translation (SRSAlgorithm.eligibleItemsForLanguage). */
	words: readonly VocabularyItem[];
	/** The size of today's review queue. */
	due: number;
	streakDays: number;
	xp: number;
}

/**
 * `_getLearningOpportunityTip`, then the home pool: the review reminder (more than 8 due), the vocabulary milestone (46 to 49 into each
 * 50), otherwise the next tip of a rotation. `index` is the stored position; the rotation advances by one on every pick.
 */
export function pickTip(input: TipInput, index: number): { tip: Tip; next: number } | null {
	const total = input.words.length;
	if (input.due > 8) return { tip: { kind: 'review', n: input.due, rest: 0 }, next: index };
	if (total > 0 && total % 50 > 45) return { tip: { kind: 'milestone', n: (Math.trunc(total / 50) + 1) * 50, rest: 50 - (total % 50) }, next: index };
	const pool: Tip[] = [{ kind: 'find', n: 0, rest: 0 }];
	if (input.streakDays >= 3) pool.push({ kind: 'streak', n: input.streakDays, rest: 0 });
	if (input.xp > 0) pool.push({ kind: 'xp', n: input.xp, rest: 0 });
	if (total > 0) pool.push({ kind: 'words', n: total, rest: 0 });
	const at = Math.max(0, index) % pool.length;
	return { tip: pool[at], next: (at + 1) % pool.length };
}

/** `_pickWordToPractice`: a learning or known word of the language with a translation and more than two letters. */
export function nudgeWord(words: readonly VocabularyItem[], rng: () => number = Math.random): VocabularyItem | null {
	const ok = words.filter((v) => v.status > 0 && v.word.trim().length > 2 && v.translation.trim() !== '');
	return ok.length === 0 ? null : ok[Math.floor(rng() * ok.length)];
}

export interface PronunciationCounters {
	pronunciationsCompleted: number;
	todayPronunciationsCompleted: number;
	lastPronunciationDate: Date;
}

/** AuthBloc._onAuthIncrementPronunciationsCompleted: the day count starts again at 1 on a new local day. */
export function nextPronunciationCounters(cur: { pronunciationsCompleted: number; todayPronunciationsCompleted: number; lastPronunciationDate: Date | null }, now: Date): PronunciationCounters {
	const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
	const newDay = cur.lastPronunciationDate === null || day(cur.lastPronunciationDate) < day(now);
	return { pronunciationsCompleted: cur.pronunciationsCompleted + 1, todayPronunciationsCompleted: newDay ? 1 : cur.todayPronunciationsCompleted + 1, lastPronunciationDate: now };
}
