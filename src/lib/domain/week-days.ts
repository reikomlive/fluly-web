// Port of WeeklyDaysLearnedRow.calculateWeekDays: the Monday to Sunday row of days learned, from the streak summary.
import type { StreakDayStatus, StreakSummary } from './streak';

export interface WeekDay {
	/** yyyy-mm-dd */
	date: string;
	/** 0 = Monday */
	index: number;
	isToday: boolean;
	isFuture: boolean;
	isPracticed: boolean;
	isPastMiss: boolean;
	status: StreakDayStatus | null;
}

const key = (d: Date) => `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const COUNTS: ReadonlyArray<StreakDayStatus> = ['practiced', 'repair', 'freeze', 'grace'];

export function calculateWeekDays(a: {
	summary: Pick<StreakSummary, 'calendarWeek' | 'week'> | null;
	/** users/{uid}.streakDays, for the days the streak covers but no record names. */
	streakDays: number;
	/** The profile's last login or a practiced record is today. */
	hasActivityToday: boolean;
	now?: Date;
}): WeekDay[] {
	const now = a.now ?? new Date();
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	const mondayOffset = (today.getDay() + 6) % 7; // JS Sunday = 0; Dart weekday Monday = 1
	const records = new Map<string, StreakDayStatus | null>();
	for (const d of a.summary?.calendarWeek ?? []) records.set(d.localDate, d.status);
	for (const d of a.summary?.week ?? []) if (!records.has(d.localDate)) records.set(d.localDate, d.status);
	const streak = Math.min(999999, Math.max(0, Math.trunc(a.streakDays)));
	return Array.from({ length: 7 }, (_, index) => {
		const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - mondayOffset + index);
		const dateKey = key(date);
		const isToday = date.getTime() === today.getTime();
		const isFuture = date.getTime() > today.getTime();
		let status = records.get(dateKey) ?? null;
		if (isToday && status === null && a.hasActivityToday) status = 'practiced';
		let isPracticed: boolean;
		if (status !== null && COUNTS.includes(status)) isPracticed = true;
		else if (!isFuture && streak > 0) {
			const daysFromToday = Math.round((today.getTime() - date.getTime()) / 86_400_000);
			isPracticed = a.hasActivityToday ? daysFromToday >= 0 && daysFromToday < streak : daysFromToday > 0 && daysFromToday <= streak;
		} else isPracticed = false;
		return { date: dateKey, index, isToday, isFuture, isPracticed, isPastMiss: !isFuture && !isToday && !isPracticed, status };
	});
}
