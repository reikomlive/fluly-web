// Port of packages/learning_core/lib/src/learning/srs_algorithm.dart: an adaptive, per-card scheduler
// (stability in days for 90% recall, difficulty 1..10). The legacy 0-5 status is still updated.
import { getLangCode } from './language';
import { normalizeForm, textContainsForm } from './deck-optimizer';
import { hasUsableTranslation, type ReviewMode, type VocabularyItem } from './vocabulary';

export const DEFAULT_DAILY_LIMIT = 10;
export const MIN_DAILY_LIMIT = 5;
export const MAX_DAILY_LIMIT = 100;
const MIN = 60_000;
const HOUR = 3_600_000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function isDue(item: VocabularyItem, now: Date = new Date()): boolean {
	if (item.isSuspended) return false;
	return !(item.dueAt.getTime() > now.getTime());
}

export function eligibleItemsForLanguage(items: Iterable<VocabularyItem>, language: string): VocabularyItem[] {
	if (language.trim() === '') return [];
	const code = getLangCode(language);
	return [...items].filter((i) => getLangCode(i.language) === code && hasUsableTranslation(i.translation));
}

export function retrievability(item: VocabularyItem, now: Date = new Date()): number {
	if (item.reviewCount === 0) return 0;
	const elapsedMinutes = Math.trunc((now.getTime() - item.lastReviewed.getTime()) / MIN); // Duration.inMinutes truncates
	const elapsedDays = Math.max(0, elapsedMinutes / 60) / 24;
	const stability = Math.max(0.1, item.stability);
	return Math.pow(1 + elapsedDays / (9 * stability), -1);
}

/** Overdue reviews first (lowest recall first), then unseen cards oldest first. */
export function dailyQueue(items: Iterable<VocabularyItem>, limit = DEFAULT_DAILY_LIMIT, now: Date = new Date()): VocabularyItem[] {
	const safeLimit = clamp(Math.trunc(limit), MIN_DAILY_LIMIT, MAX_DAILY_LIMIT);
	const due = [...items].filter((i) => isDue(i, now));
	due.sort((a, b) => {
		const aNew = a.reviewCount === 0;
		const bNew = b.reviewCount === 0;
		if (aNew !== bNew) return aNew ? 1 : -1;
		if (aNew) return a.createdAt.getTime() - b.createdAt.getTime();
		const recall = retrievability(a, now) - retrievability(b, now);
		if (recall !== 0) return recall;
		return a.dueAt.getTime() - b.dueAt.getTime();
	});
	return due.slice(0, safeLimit);
}

export function dailyQueueForLanguage(items: Iterable<VocabularyItem>, language: string, limit = DEFAULT_DAILY_LIMIT, now?: Date): VocabularyItem[] {
	return dailyQueue(eligibleItemsForLanguage(items, language), limit, now);
}

const MODE_INDEX: Record<ReviewMode, number> = { recognition: 0, cloze: 1, listening: 2, production: 3 };

function contextContainsCard(context: string, item: VocabularyItem): boolean {
	return new Set([item.word, item.baseForm, ...item.inflections]).size > 0 && [...new Set([item.word, item.baseForm, ...item.inflections])].some((f) => textContainsForm(context, f));
}

export function availableModes(item: VocabularyItem): ReviewMode[] {
	const modes: ReviewMode[] = ['recognition', 'listening', 'production'];
	const context = item.sentenceContext?.trim() ?? '';
	if (context !== '' && contextContainsCard(context, item)) modes.splice(1, 0, 'cloze');
	return modes;
}

export function recommendedMode(item: VocabularyItem): ReviewMode {
	if (item.reviewCount === 0) return 'recognition';
	const modes = availableModes(item);
	modes.sort((a, b) => {
		const count = (item.reviewModeCounts[a] ?? 0) - (item.reviewModeCounts[b] ?? 0);
		if (count !== 0) return count;
		if (a === item.lastReviewMode) return 1;
		if (b === item.lastReviewMode) return -1;
		return MODE_INDEX[a] - MODE_INDEX[b];
	});
	return modes[0];
}

function intervalMs(stability: number, rating: number): number {
	if (rating === 1) return 10 * MIN;
	const multiplier = rating === 2 ? 0.65 : rating === 3 ? 1.0 : 1.35;
	const hours = Math.round(stability * multiplier * 24);
	return Math.max(rating === 2 ? 6 : 24, hours) * HOUR;
}

function statusFor(stability: number, rating: number): number {
	if (rating === 1) return 1;
	if (stability < 1) return 1;
	if (stability < 3) return 2;
	if (stability < 8) return 3;
	if (stability < 21) return 4;
	return 5;
}

function leechReason(lapses: number, reviewCount: number, stability: number): string | null {
	return lapses >= 8 && reviewCount >= 12 && stability < 2 ? 'leech_low_value' : null;
}

/** Applies one review and returns the complete card state to persist. Rating: 1 Again, 2 Hard, 3 Good, 4 Easy. */
export function review(item: VocabularyItem, args: { rating: number; mode: ReviewMode; now?: Date }): VocabularyItem {
	const now = args.now ?? new Date();
	const grade = clamp(Math.trunc(args.rating), 1, 4);
	const recall = retrievability(item, now);
	const oldDifficulty = clamp(item.difficulty, 1, 10);
	const difficulty = clamp(oldDifficulty + (3 - grade) * 0.65 - (oldDifficulty - 5) * 0.08, 1, 10);
	const oldStability = Math.max(0.1, item.stability);
	let stability: number;
	if (grade === 1) {
		stability = Math.max(0.15, oldStability * (0.28 + (10 - difficulty) * 0.025));
	} else {
		const gradeBonus = grade === 2 ? 0.65 : grade === 3 ? 1.0 : 1.45;
		const difficultyBonus = 1 + (10 - difficulty) / 10;
		const forgettingBonus = 1 + clamp(1 - recall, 0, 1) * 1.7;
		const diminishing = 1 / Math.pow(oldStability, 0.16);
		stability = clamp(oldStability * (1 + gradeBonus * difficultyBonus * forgettingBonus * diminishing), 0.15, 3650);
	}
	const counts = { ...item.reviewModeCounts };
	counts[args.mode] = (counts[args.mode] ?? 0) + 1;
	const lapses = item.lapses + (grade === 1 ? 1 : 0);
	const suspension = leechReason(lapses, item.reviewCount + 1, stability);
	return {
		...item,
		status: statusFor(stability, grade),
		lastReviewed: now,
		timesEncountered: item.timesEncountered + 1,
		stability,
		difficulty,
		lapses,
		reviewCount: item.reviewCount + 1,
		dueAt: new Date(now.getTime() + intervalMs(stability, grade)),
		lastReviewMode: args.mode,
		reviewModeCounts: counts,
		isSuspended: suspension !== null,
		// copyWith keeps the previous reason when the new one is null (Dart `suspensionReason ?? this.suspensionReason`)
		suspensionReason: suspension ?? item.suspensionReason
	};
}

export function previewIntervalMs(item: VocabularyItem, rating: number): number {
	const r = review(item, { rating: clamp(Math.trunc(rating), 1, 4), mode: item.lastReviewMode, now: item.lastReviewed });
	return r.dueAt.getTime() - item.lastReviewed.getTime();
}

export function formatInterval(ms: number): string {
	const minutes = Math.trunc(ms / MIN);
	const hours = Math.trunc(ms / HOUR);
	const days = Math.trunc(ms / (24 * HOUR));
	if (minutes < 60) return `${Math.max(1, minutes)}m`;
	if (hours < 24) return `${hours}h`;
	if (days < 30) return `${days}d`;
	if (days < 365) return `${Math.round(days / 30)}mo`;
	return `${(days / 365).toFixed(1)}y`;
}

/** Records seeing the lexeme in a later lesson (leeches come back in context). */
export function recordAuthenticEncounter(
	item: VocabularyItem,
	a: { lessonId: string; sentence?: string; audioUrl?: string; timestamp?: number; audioEnd?: number; now?: Date }
): VocabularyItem {
	const now = a.now ?? new Date();
	if (item.recentSourceLessonIds.includes(a.lessonId)) return item;
	const sourceIds = [a.lessonId, ...item.recentSourceLessonIds].slice(0, 10);
	const reintroduce = item.isSuspended && item.suspensionReason === 'leech_low_value';
	const contextualDue = new Date(now.getTime() + 4 * HOUR);
	return {
		...item,
		timesEncountered: item.timesEncountered + 1,
		authenticEncounterCount: item.authenticEncounterCount + 1,
		lastEncounteredAt: now,
		recentSourceLessonIds: sourceIds,
		sourceLessonId: a.lessonId,
		// Dart's copyWith keeps the old value when the new one is null
		sentenceContext: a.sentence ?? item.sentenceContext,
		sourceAudioUrl: a.audioUrl ?? item.sourceAudioUrl,
		timestamp: a.timestamp ?? item.timestamp,
		audioEnd: a.audioEnd ?? item.audioEnd,
		isSuspended: reintroduce ? false : item.isSuspended,
		suspensionReason: reintroduce ? null : item.suspensionReason,
		dueAt: reintroduce || item.dueAt.getTime() > contextualDue.getTime() ? contextualDue : item.dueAt
	};
}

export { normalizeForm };
