// AI word explanation (services/lesson/ai/services/ai_word_explainer.dart): the cache in the preferences under `ai_expl_<target>_<native>_<text>`
// and the free person's 5 a day (`ai_usage_date` and `ai_usage_count`). The text comes from the Supabase `web-tools` function (action `explain-word`).
import type { PrefsStore } from '../storage/prefs';

export const FREE_DAILY_EXPLANATIONS = 5;
export const MAX_EXPLAIN_TEXT = 200;

/** `cacheKey`: the lowercased, trimmed text between the two languages. */
export const explainKey = (text: string, target: string, native: string): string => `${target}_${native}_${text.trim().toLowerCase()}`;
export const explainPrefKey = (key: string): string => `ai_expl_${key}`;

/** The saved explanation of a word, if there is one. */
export const savedExplanation = (prefs: PrefsStore, key: string): string | null => prefs.getString(explainPrefKey(key));

/** Flutter saves only an answer longer than 10 characters. */
export function saveExplanation(prefs: PrefsStore, key: string, text: string): void {
	if (text.length > 10) prefs.setString(explainPrefKey(key), text);
}

/** `_checkAndIncrementDailyLimit`: a new day starts again at one, five a day, the count is only kept when one is allowed. */
export function takeFreeExplanation(prefs: PrefsStore, today: string): boolean {
	if ((prefs.getString('ai_usage_date') ?? '') !== today) {
		prefs.setString('ai_usage_date', today);
		prefs.setInt('ai_usage_count', 1);
		return true;
	}
	const count = prefs.getInt('ai_usage_count') ?? 0;
	if (count >= FREE_DAILY_EXPLANATIONS) return false;
	prefs.setInt('ai_usage_count', count + 1);
	return true;
}

export type ExplainAnswer = { kind: 'text'; text: string } | { kind: 'off' } | { kind: 'bad' };

export function parseExplanation(data: unknown): ExplainAnswer {
	if (typeof data !== 'object' || data === null || Array.isArray(data)) return { kind: 'bad' };
	const d = data as Record<string, unknown>;
	if (d.configured === false) return { kind: 'off' };
	return typeof d.explanation === 'string' && d.explanation.trim() !== '' ? { kind: 'text', text: d.explanation.trim() } : { kind: 'bad' };
}
