// Analytics and Retention tabs: the published dashboard of apps/fluly/analytics-functions (publish.mjs), read exactly as Flutter's
// AnalyticsReportRepository and AnalyticsReport read it (packages/shared_ui/lib/screens/admin/retention/analytics_report.dart):
//   analyticsDashboard/current                                   header {generation, asOf, coverageStart, firstDate, lastDate, closedThrough, totalProfiles, premiumHealth, segments}
//   analyticsDashboard/{generation}/windows/{segment}~{week}     {days: {yyyy-MM-dd: {daily, cohorts, behavior, funnel}}}, week = floor(epoch day / 7)
// This file is the only place in the web that knows that format. No aggregation happens here: every number comes from the published report.
// The functions are NOT deployed (uncommitted work in the monorepo), so `analyticsDashboard/current` does not exist yet; `latest()` then answers
// 'not-deployed' and the tab says so (see AnalyticsTab.svelte).
import type { Backend } from '$lib/firebase/backend';

export type Json = Record<string, unknown>;
type Store = Pick<Backend, 'adminGetDoc'>;

export const RETENTION_OFFSETS = [1, 2, 3, 7, 14, 30, 60, 90] as const;
export const MINIMUM_INSIGHT_SAMPLE = 30;
const DAY = 86_400_000;

export const utcDay = (t: Date | number): Date => {
	const d = new Date(t);
	return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};
export const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * DAY);
/** analyticsDate: yyyy-MM-dd of a UTC day. */
export const analyticsDate = (d: Date): string => d.toISOString().slice(0, 10);
const parseDay = (s: unknown): Date => new Date(`${String(s)}T00:00:00Z`);
export const metricRate = (n: number, d: number): number | null => (d > 0 ? n / d : null);

export class RetentionCount {
	constructor(
		readonly eligible: number,
		readonly retained: number
	) {}
	get rate(): number | null {
		return metricRate(this.retained, this.eligible);
	}
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});

export class AnalyticsReport {
	constructor(
		readonly header: Json,
		readonly days: Record<string, Json>
	) {}
	get first(): Date {
		return parseDay(this.header.firstDate);
	}
	get closed(): Date {
		return parseDay(this.header.closedThrough);
	}
	get today(): Date {
		return parseDay(this.header.lastDate);
	}
	get segments(): string[] {
		return Array.isArray(this.header.segments) ? this.header.segments.filter((x): x is string => typeof x === 'string') : [];
	}
	section(day: Date, key: string): Json {
		return obj(this.days[analyticsDate(day)]?.[key]);
	}
	hasCoverage(start: Date, end: Date): boolean {
		return start >= this.first && end <= this.today;
	}
	*dates(start: Date, end: Date): Generator<Date> {
		for (let d = start; d <= end; d = addDays(d, 1)) yield d;
	}
	count(day: Date, key: string): number {
		return num(this.section(day, 'daily')[key]);
	}
	totals(start: Date, end: Date, key: string): Record<string, number> {
		const out: Record<string, number> = {};
		for (const day of this.dates(start, end)) for (const [k, v] of Object.entries(this.section(day, key))) if (typeof v === 'number') out[k] = (out[k] ?? 0) + v;
		return out;
	}
	retention(start: Date, end: Date, cohort: string, offset: number, learning: boolean): RetentionCount {
		let eligible = 0;
		let retained = 0;
		for (const day of this.dates(start, end)) {
			const c = this.section(day, 'cohorts')[`${cohort}_d${offset}`];
			if (!Array.isArray(c)) continue;
			eligible += num(c[0]);
			retained += num(c[learning ? 2 : 1]);
		}
		return new RetentionCount(eligible, retained);
	}
	comparison(start: Date, end: Date, cohort: string, behavior: string, learning: boolean): { control: RetentionCount; acted: RetentionCount } {
		const c = [0, 0, 0, 0, 0, 0];
		for (const day of this.dates(start, end)) {
			const raw = this.section(day, 'behavior')[`${cohort}_${behavior}`];
			if (!Array.isArray(raw)) continue;
			for (let i = 0; i < c.length; i++) c[i] += num(raw[i]);
		}
		return { control: new RetentionCount(c[0], c[learning ? 2 : 1]), acted: new RetentionCount(c[3], c[learning ? 5 : 4]) };
	}
	cohortSize(day: Date, cohort: string): number {
		return num(this.section(day, 'cohorts')[`${cohort}_size`]);
	}
	static medianSession(totals: Record<string, number>): number | null {
		const bounds = [5, 15, 30, 60, 120, 300, 600, 1200, 2400, 4800, 9600, 86400];
		const total = Math.trunc(totals.sessions ?? 0);
		if (total === 0) return null;
		const ranks = [Math.trunc((total + 1) / 2), Math.trunc((total + 2) / 2)];
		let cumulative = 0;
		let sum = 0;
		for (let i = 0; i < bounds.length; i++) {
			const next = cumulative + (totals[`session_${i}`] ?? 0);
			for (const r of ranks) if (r > cumulative && r <= next) sum += ((i === 0 ? 0 : bounds[i - 1]) + bounds[i]) / 2;
			cumulative = Math.trunc(next);
		}
		return sum / 2;
	}
}

export type Latest = { kind: 'ok'; header: Json } | { kind: 'not-deployed' } | { kind: 'denied' } | { kind: 'error' };

const isDenied = (e: unknown) => (e as { code?: string })?.code === 'permission-denied';

/** AnalyticsReportRepository: the header (server read), then the week windows of one segment, 8 in parallel, cached per generation. */
export class AnalyticsRepository {
	private generation: string | null = null;
	private cache = new Map<string, Promise<Json>>();
	constructor(private store: Store) {}

	async latest(): Promise<Latest> {
		let header: Json | null;
		try {
			header = await this.store.adminGetDoc('analyticsDashboard/current');
		} catch (e) {
			return isDenied(e) ? { kind: 'denied' } : { kind: 'error' };
		}
		if (!header || typeof header.generation !== 'string' || typeof header.firstDate !== 'string' || typeof header.lastDate !== 'string') return { kind: 'not-deployed' };
		if (header.generation !== this.generation) {
			this.generation = header.generation;
			this.cache.clear();
		}
		return { kind: 'ok', header };
	}

	async load(header: Json, segment: string, start: Date, end: Date): Promise<AnalyticsReport> {
		const earliest = parseDay(header.firstDate);
		const latest = parseDay(header.lastDate);
		if (start < earliest) start = earliest;
		if (end > latest) end = latest;
		const first = Math.floor(start.getTime() / DAY / 7);
		const last = Math.floor(end.getTime() / DAY / 7);
		const days: Record<string, Json> = {};
		for (let block = first; block <= last; block += 8) {
			const ids: string[] = [];
			for (let i = block; i < block + 8 && i <= last; i++) ids.push(windowId(segment, i));
			for (const bundle of await Promise.all(ids.map((id) => this.window(String(header.generation), id)))) Object.assign(days, bundle);
		}
		return new AnalyticsReport(header, days);
	}

	private window(generation: string, id: string): Promise<Json> {
		const key = `analyticsDashboard/${generation}/windows/${id}`;
		if (this.cache.size >= 256 && !this.cache.has(key)) this.cache.delete(this.cache.keys().next().value as string);
		let p = this.cache.get(key);
		if (!p) {
			p = this.store.adminGetDoc(key).then((d) => obj(d?.days) as Json);
			p.catch(() => this.cache.delete(key));
			this.cache.set(key, p);
		}
		return p;
	}
}

/** `{segment}~{week}`. A segment is `all` or `{dimension}~{value}` from the header's `segments` list. */
export const windowId = (segment: string, week: number) => `${segment}~${week}`;
