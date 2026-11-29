// The pure parts of reader_screen_web.dart's lesson completion (_markLessonAsComplete and what it reads).
import { generateCleanId, tokenizeText } from './language';

/** `calculatedXp`: (1 + words learned this session).clamp(50, 200). */
export const completionXp = (wordsLearned: number): number => Math.min(200, Math.max(50, 1 + wordsLearned));

/** The web reader's `_sessionXpTotal` shown on the completion panel: 20 + 2 per tapped word + 10 per learned word (+15 at full vocab progress) + listening bonus, clamped 20..300. */
export function sessionXpTotal(a: { tappedManual: number; learned: number; vocabProgress: number; bonusXp: number }): number {
	const mastery = a.vocabProgress >= 1 ? 15 : 0;
	return Math.min(300, Math.max(20, 20 + a.tappedManual * 2 + a.learned * 10 + mastery + a.bonusXp));
}

/** `_snapshotUnknownWords`: distinct clean ids of every token in the lesson text whose stored status is 0 (or missing). */
export function unknownWords(chunks: readonly string[], language: string, statusOf: (cleanId: string) => number): Set<string> {
	const tokens = new Set<string>();
	for (const chunk of chunks) for (const w of tokenizeText(chunk, language)) {
		const id = generateCleanId(w);
		if (id !== '') tokens.add(id);
	}
	return new Set([...tokens].filter((w) => statusOf(w) === 0));
}

/** `_allWordsExplored`: there are unknown words and every one has been tapped. */
export const allWordsExplored = (unknown: ReadonlySet<string>, tapped: ReadonlySet<string>): boolean => unknown.size > 0 && [...unknown].every((w) => tapped.has(w));

/** `_vocabProgress`: 1.0 when nothing was unknown. */
export const vocabProgress = (unknown: ReadonlySet<string>, tapped: ReadonlySet<string>): number => (unknown.size === 0 ? 1 : tapped.size / unknown.size);

export interface LessonCounters {
	lessonsCompleted: number;
	todayLessonsCompleted: number;
	lastLessonDate: Date | null;
}

/** AuthBloc._onAuthIncrementLessonsCompleted: the new counters and the date to write. */
export function nextLessonCounters(cur: LessonCounters, now: Date): { lessonsCompleted: number; todayLessonsCompleted: number; lastLessonDate: Date } {
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const last = cur.lastLessonDate;
	const isNewDay = last === null || new Date(last.getFullYear(), last.getMonth(), last.getDate()).getTime() < today;
	return { lessonsCompleted: cur.lessonsCompleted + 1, todayLessonsCompleted: isNewDay ? 1 : cur.todayLessonsCompleted + 1, lastLessonDate: now };
}

/** `dateId` of the activity log document: DateTime.now().toIso8601String().split('T').first, which is the LOCAL date. */
export const activityDateId = (now: Date): string => `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
