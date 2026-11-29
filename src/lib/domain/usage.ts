// Port of `_checkAndIncrementFreeLimit` (reader_screen_web.dart:2349-2384).
export const DAILY_LOOKUPS_LIMIT = 500;

/** Local-date YYYY-MM-DD, same as Dart `DateTime.now().toIso8601String().split('T').first`. */
export function localDateKey(d: Date = new Date()): string {
	const y = String(d.getFullYear()).padStart(4, '0');
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

export type UsageDecision =
	| { allowed: true; op: 'set'; data: { date: string; count: number } }
	| { allowed: true; op: 'update'; data: { count: number } }
	| { allowed: false };

/** `snapshot` is null when the document does not exist. */
export function nextDictionaryUsage(snapshot: Record<string, unknown> | null, today: string): UsageDecision {
	if (snapshot === null) return { allowed: true, op: 'set', data: { date: today, count: 1 } };
	const lastDate = typeof snapshot.date === 'string' ? snapshot.date : '';
	const count = typeof snapshot.count === 'number' ? snapshot.count : 0;
	if (lastDate !== today) return { allowed: true, op: 'set', data: { date: today, count: 1 } };
	if (count < DAILY_LOOKUPS_LIMIT) return { allowed: true, op: 'update', data: { count: count + 1 } };
	return { allowed: false };
}
