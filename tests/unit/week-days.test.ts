import { describe, expect, it } from 'vitest';
import { calculateWeekDays } from '../../src/lib/domain/week-days';

const WED = new Date(2026, 11, 2, 10); // Wednesday, local time
const flags = (d: ReturnType<typeof calculateWeekDays>) => d.map((x) => (x.isPracticed ? 'x' : '.')).join('');

describe('calculateWeekDays (WeeklyDaysLearnedRow.calculateWeekDays)', () => {
	it('starts on Monday and marks today and the future', () => {
		const d = calculateWeekDays({ summary: null, streakDays: 0, hasActivityToday: false, now: WED });
		expect(d.map((x) => x.date)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
		expect(d.map((x) => x.isToday)).toEqual([false, false, true, false, false, false, false]);
		expect(d.map((x) => x.isFuture)).toEqual([false, false, false, true, true, true, true]);
		expect(d.map((x) => x.isPastMiss)).toEqual([true, true, false, false, false, false, false]);
	});
	it('Sunday is the last day of its week', () => {
		const d = calculateWeekDays({ summary: null, streakDays: 0, hasActivityToday: false, now: new Date(2026, 11, 6, 9) });
		expect(d[0].date).toBe('2026-11-30');
		expect(d[6].isToday).toBe(true);
	});
	it('practiced, repair, freeze and grace count; rest and missed do not', () => {
		const status = ['practiced', 'repair', 'freeze', 'grace', 'rest', 'missed', null] as const;
		const calendarWeek = status.map((s, i) => ({ localDate: calculateWeekDays({ summary: null, streakDays: 0, hasActivityToday: false, now: WED })[i].date, status: s }));
		const d = calculateWeekDays({ summary: { calendarWeek, week: [] }, streakDays: 0, hasActivityToday: false, now: new Date(2026, 11, 6, 9) });
		expect(flags(d)).toBe('xxxx...');
	});
	it('today with activity but no record counts as practiced', () => {
		expect(flags(calculateWeekDays({ summary: null, streakDays: 0, hasActivityToday: true, now: WED }))).toBe('..x....');
	});
	it('the streak fills the days it covers when no record names them', () => {
		expect(flags(calculateWeekDays({ summary: null, streakDays: 2, hasActivityToday: true, now: WED }))).toBe('.xx....');
		expect(flags(calculateWeekDays({ summary: null, streakDays: 2, hasActivityToday: false, now: WED }))).toBe('xx.....');
		expect(flags(calculateWeekDays({ summary: null, streakDays: 30, hasActivityToday: true, now: WED }))).toBe('xxx....');
	});
	it('records win over the streak and the rolling week fills what the calendar week lacks', () => {
		const d = calculateWeekDays({ summary: { calendarWeek: [], week: [{ localDate: '2026-12-01', status: 'practiced' }] }, streakDays: 0, hasActivityToday: false, now: WED });
		expect(flags(d)).toBe('.x.....');
	});
});
