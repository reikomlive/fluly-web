// WeeklyActivityChart: the days of the calendar week (Monday to Sunday) and the numbers of users/{uid}/activity_log/{yyyy-MM-dd}.
export interface DayData {
	date: Date;
	id: string;
	xp: number;
	minutes: number;
	lessons: number;
	hasSession: boolean;
}
const pad = (n: number) => String(n).padStart(2, '0');
export const dateId = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Monday of the week of `now` at local midnight. */
export function weekStart(now: Date): Date {
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	const back = (today.getDay() + 6) % 7; // Monday = 0
	return new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
}
export const emptyWeek = (now: Date): DayData[] => {
	const monday = weekStart(now);
	return Array.from({ length: 7 }, (_, i) => {
		const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
		return { date, id: dateId(date), xp: 0, minutes: 0, lessons: 0, hasSession: false };
	});
};
/** Only days that have happened are fetched. */
export const idsToFetch = (now: Date): string[] => emptyWeek(now).slice(0, ((now.getDay() + 6) % 7) + 1).map((d) => d.id);
/** `hasSession` in Flutter's _DayData: any XP, minutes or lesson. */
export function applyLog(days: DayData[], logs: Record<string, Record<string, unknown> | null>): DayData[] {
	return days.map((d) => {
		const data = logs[d.id];
		if (!data) return d;
		const xp = typeof data.totalXP === 'number' ? Math.trunc(data.totalXP) : 0;
		const minutes = typeof data.totalMinutes === 'number' ? Math.trunc(data.totalMinutes) : 0;
		const lessons = Array.isArray(data.lessonsInteracted) ? data.lessonsInteracted.length : 0;
		return { ...d, xp, minutes, lessons, hasSession: xp > 0 || minutes > 0 || lessons > 0 };
	});
}
