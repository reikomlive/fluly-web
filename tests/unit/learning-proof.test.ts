import { describe, expect, it } from 'vitest';
import { daysBetween, displayedLevel, proofFromAttempts, retakeDue, weakestSkill } from '../../src/lib/domain/learning-proof';
import { applyLog, dateId, emptyWeek, idsToFetch, weekStart } from '../../src/lib/domain/weekly-activity';

const at = (iso: string) => ({ seconds: Date.parse(iso) / 1000, nanoseconds: 0 });
const attempt = (iso: string, level: string, theta: number, bank = 'v1', domains: Record<string, unknown> = {}) => ({ completedAt: at(iso), bankVersion: bank, overallLevel: level, overallTheta: theta, domains });

describe('learning proof (LearningProof.fromAttempts)', () => {
	it('nothing usable gives null; attempts without a date, bank or level are ignored', () => {
		expect(proofFromAttempts([])).toBeNull();
		expect(proofFromAttempts([{ bankVersion: 'v1', overallLevel: 'A1' }, { completedAt: at('2026-01-01'), overallLevel: 'A1' }, { completedAt: at('2026-01-01'), bankVersion: 'v1', overallLevel: '' }])).toBeNull();
	});
	it('first against latest on the same bank; the days between them; the weakest skill', () => {
		const p = proofFromAttempts([
			attempt('2026-03-01T00:00:00Z', 'B1', 0.8, 'v1', { vocabulary: { level: 'B1', theta: 0.9 }, grammar: { level: 'A2', theta: -0.2 } }),
			attempt('2026-01-01T00:00:00Z', 'A2', -0.4, 'v1', { vocabulary: { level: 'A2', theta: -0.3 }, grammar: { level: 'A1', theta: -1 }, reading: { level: '', theta: 1 }, listening: { level: 'A1', theta: NaN } })
		])!;
		expect(p).toMatchObject({ baselineLevel: 'A2', latestLevel: 'B1', attempts: 2, mostRecentLevel: null, isProvisional: false });
		expect(p.thetaGain).toBeCloseTo(1.2);
		expect(daysBetween(p)).toBe(59);
		expect(displayedLevel(p)).toBe('B1');
		expect(weakestSkill(p)).toBe('grammar');
		expect(Object.keys(p.baselineSkills).sort()).toEqual(['grammar', 'vocabulary']);
	});
	it('a newer attempt on another bank is shown as the level but not compared', () => {
		const p = proofFromAttempts([attempt('2026-01-01T00:00:00Z', 'A2', 0, 'v1'), attempt('2026-02-01T00:00:00Z', 'B2', 1, 'v2')])!;
		expect(p.attempts).toBe(1);
		expect(p.mostRecentLevel).toBe('B2');
		expect(displayedLevel(p)).toBe('B2');
		expect(daysBetween(p)).toBe(0);
	});
	it('a retake is due after 30 days', () => {
		const p = proofFromAttempts([attempt('2026-01-01T00:00:00Z', 'A1', 0)])!;
		expect(retakeDue(p, new Date('2026-01-30T00:00:00Z'))).toBe(false);
		expect(retakeDue(p, new Date('2026-01-31T00:00:00Z'))).toBe(true);
	});
});

describe('weekly activity', () => {
	it('weeks run Monday to Sunday; only the days that have happened are read', () => {
		const wed = new Date(2026, 10, 25, 15, 0); // Wednesday 25 Nov 2026
		expect(dateId(weekStart(wed))).toBe('2026-11-23');
		expect(emptyWeek(wed).map((d) => d.id)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']);
		expect(idsToFetch(wed)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25']);
		expect(idsToFetch(new Date(2026, 10, 29)).length).toBe(7); // Sunday
		expect(idsToFetch(new Date(2026, 10, 23)).length).toBe(1); // Monday
	});
	it('totals come from the log documents; a day with nothing is not a session', () => {
		const wed = new Date(2026, 10, 25);
		const days = applyLog(emptyWeek(wed), { '2026-11-23': { totalXP: 40, totalMinutes: 12, lessonsInteracted: ['a', 'b'] }, '2026-11-24': { totalXP: 0, totalMinutes: 0, lessonsInteracted: [] }, '2026-11-25': null });
		expect(days[0]).toMatchObject({ xp: 40, minutes: 12, lessons: 2, hasSession: true });
		expect(days[1].hasSession).toBe(false);
		expect(days[2].hasSession).toBe(false);
	});
});
