// Presentation helpers of the Analytics tab (analytics_tab.dart): date ranges, labels, formats and the derived rates. No data access here;
// the report format lives in data/analytics.ts.
import { AnalyticsReport, MINIMUM_INSIGHT_SAMPLE, RetentionCount, addDays, metricRate, utcDay } from './data/analytics';

export const SECTIONS = [
	['overview', 'Overview'],
	['retention', 'Retention'],
	['funnel', 'Onboarding'],
	['learning', 'Learning'],
	['behavior', 'Behaviours'],
	['insights', 'Insights']
] as const;
export type Section = (typeof SECTIONS)[number][0];

export const STEPS: Array<[string, string]> = [
	['targetLanguage', 'Target language'],
	['miniLesson', 'Mini lesson and level'],
	['dailyGoal', 'Daily goal'],
	['ageCheck', 'Age check'],
	['account', 'Registration or sign-in'],
	['personalization', 'Personalization'],
	['firstActivity', 'First lesson'],
	['notifications', 'Notification choice'],
	['premium', 'Premium offer']
];
export const BEHAVIORS: Array<[string, string]> = [
	['onboardingCompleted', 'Completed onboarding'],
	['miniCompleted', 'Completed the mini lesson'],
	['lessonCompleted', 'Completed a lesson'],
	['partnerMatch', 'Replied to a language partner'],
	['videoStarted', 'Used video learning'],
	['subscribed', 'Had verified Premium']
];
export const PERIODS: Array<[string, string]> = [
	['today', 'Today'],
	['yesterday', 'Yesterday'],
	['7', 'Last 7 days'],
	['14', 'Last 14 days'],
	['30', 'Last 30 days'],
	['90', 'Last 90 days'],
	['custom', 'Custom date range']
];
export const DIMENSIONS: Array<[string, string]> = [
	['version', 'App version'],
	['platform', 'Platform'],
	['language', 'Target language'],
	['level', 'Proficiency level'],
	['plan', 'Free or Premium']
];

/** _load: the selected range and the previous range of the same length (all UTC days). */
export function rangeFor(period: string, custom: { start: Date; end: Date } | null, now = new Date()) {
	const today = utcDay(now);
	const yesterday = addDays(today, -1);
	const end = period === 'today' ? today : period === 'custom' && custom ? custom.end : yesterday;
	const start = period === 'today' || period === 'yesterday' ? end : period === 'custom' && custom ? custom.start : addDays(end, -((Number.parseInt(period, 10) || 30) - 1));
	const length = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
	return { start, end, previousStart: addDays(start, -length) };
}

export class Selection {
	constructor(
		readonly report: AnalyticsReport,
		readonly start: Date,
		readonly end: Date,
		readonly previousStart: Date
	) {}
	get previousEnd() {
		return addDays(this.start, -1);
	}
	get comparable() {
		return !(this.end > this.report.closed) && this.report.hasCoverage(this.previousStart, this.end);
	}
	get daily() {
		return this.report.totals(this.start, this.end, 'daily');
	}
	get previousDaily() {
		return this.comparable ? this.report.totals(this.previousStart, this.previousEnd, 'daily') : {};
	}
	get funnel() {
		return this.report.totals(this.start, this.end, 'funnel');
	}
	get previousFunnel() {
		return this.comparable ? this.report.totals(this.previousStart, this.previousEnd, 'funnel') : {};
	}
	previousRetention(offset: number): RetentionCount | null {
		const r = this.report;
		if (!r.hasCoverage(this.previousStart, this.end)) return null;
		const mature = addDays(r.closed, -offset);
		const endOfComparable = this.end < mature ? this.end : mature;
		if (endOfComparable < this.start) return null;
		const matchedEnd = new Date(this.previousStart.getTime() + (endOfComparable.getTime() - this.start.getTime()));
		return r.retention(this.previousStart, matchedEnd, 'account', offset, false);
	}
}

export const per = (t: Record<string, number>, a: string, b: string) => metricRate(t[a] ?? 0, t[b] ?? 0);
export const perWindow = (s: Selection, metric: string) => (!s.report.hasCoverage(addDays(s.end, -29), s.end) ? null : metricRate(s.report.count(s.end, metric), s.report.count(s.end, 'mau')));
export const drop = (t: Record<string, number>, key: string) => {
	const r = per(t, `${key}_complete`, `${key}_view`);
	return r === null ? null : 1 - r;
};
export function largestDrop(t: Record<string, number>): { label: string; rate: number; entrants: number } | null {
	let best: { label: string; rate: number; entrants: number } | null = null;
	for (const [key, label] of STEPS) {
		const entrants = t[`${key}_view`] ?? 0;
		if (entrants < MINIMUM_INSIGHT_SAMPLE) continue;
		const rate = drop(t, key)!;
		if (!best || rate > best.rate) best = { label, rate, entrants };
	}
	return best;
}

export function segmentLabel(value: string): string {
	const parts = value.split('~');
	const last = parts.at(-1) ?? '';
	if (parts[0] === 'level') return last.toUpperCase();
	if (parts[0] === 'plan') return ({ free: 'Free', premium: 'Premium', unknown: 'Unknown' } as Record<string, string>)[last] ?? last;
	return last;
}

export function compareVersions(a: string, b: string): number {
	const nums = (s: string) => [...s.matchAll(/\d+/g)].map((m) => Number(m[0]));
	const l = nums(a);
	const r = nums(b);
	for (let i = 0; i < 4; i++) {
		const c = (l[i] ?? 0) - (r[i] ?? 0);
		if (c !== 0) return c;
	}
	return a < b ? -1 : a > b ? 1 : 0;
}

const nf = new Intl.NumberFormat('en-US');
export const integer = (v: number) => nf.format(v);
export const decimal = (v: number) => v.toFixed(1);
export const percent = (v: number | null) => (v === null ? '-' : `${(v * 100).toFixed(1)}%`);
export const points = (v: number) => `${(v * 100).toFixed(1)} pp`;
export function duration(v: number | null): string {
	if (v === null) return '-';
	if (v < 60) return `${Math.round(v)} sec`;
	if (v < 3600) return `${(v / 60).toFixed(1)} min`;
	if (v < 86400) return `${(v / 3600).toFixed(1)} hr`;
	return `${(v / 86400).toFixed(1)} days`;
}
export const rateWithCount = (c: RetentionCount) => (c.eligible === 0 ? '-' : `${percent(c.rate)} (${integer(c.retained)}/${integer(c.eligible)})`);
export const dayLabel = (d: Date) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
