<script lang="ts">
	// Analytics and Retention tabs: port of analytics_tab.dart (the dashboard published by analytics-functions). When the dashboard does not
	// exist (the functions are not deployed), the tab says so and shows the released app's client-side tabs instead (LegacyTabs.svelte), which is
	// what Flutter shows when its analytics journal is not running.
	import { getBackend } from '$lib/firebase/backend';
	import Button from '$lib/ui/Button.svelte';
	import LineChart from './LineChart.svelte';
	import LegacyTabs from './LegacyTabs.svelte';
	import { AnalyticsRepository, AnalyticsReport, RETENTION_OFFSETS, MINIMUM_INSIGHT_SAMPLE, addDays, analyticsDate, metricRate, utcDay, type Json, type RetentionCount } from './data/analytics';
	import { BEHAVIORS, DIMENSIONS, PERIODS, SECTIONS, STEPS, Selection, compareVersions, dayLabel, decimal, drop, duration, integer, largestDrop, per, percent, perWindow, points, rangeFor, rateWithCount, segmentLabel, type Section } from './analytics-view';

	let { initial = 'overview' }: { initial?: Section } = $props();

	type Status = { kind: 'loading' } | { kind: 'not-deployed' } | { kind: 'denied' } | { kind: 'error' } | { kind: 'ok'; sel: Selection };
	let repo: AnalyticsRepository | null = null;
	let status = $state.raw<Status>({ kind: 'loading' });
	// svelte-ignore state_referenced_locally
	let section = $state<Section>(initial);
	let period = $state('30');
	let dimension = $state('all');
	let segment = $state('all');
	let cohort = $state('account');
	let learning = $state(false);
	let custom = $state.raw<{ start: Date; end: Date } | null>(null);
	let customFrom = $state('');
	let customTo = $state('');
	let customError = $state('');
	let versions = $state.raw<AnalyticsReport[] | null | 'error'>(null);
	let versionKeys = $state.raw<string[]>([]);

	async function load(known?: Json) {
		status = { kind: 'loading' };
		versions = null;
		try {
			repo ??= new AnalyticsRepository(await getBackend());
			let header = known;
			if (!header) {
				const l = await repo.latest();
				if (l.kind !== 'ok') return void (status = l);
				header = l.header;
			}
			const r = rangeFor(period, custom);
			const report = await repo.load(header, segment, r.previousStart, utcDay(new Date()));
			status = { kind: 'ok', sel: new Selection(report, r.start, r.end, r.previousStart) };
		} catch (e) {
			status = (e as { code?: string })?.code === 'permission-denied' ? { kind: 'denied' } : { kind: 'error' };
		}
	}
	$effect(() => void load());
	const header = () => (status.kind === 'ok' ? status.sel.report.header : undefined);

	function choosePeriod(p: string) {
		if (p === 'custom') return void (period = 'custom');
		period = p;
		void load(header());
	}
	function applyCustom(e: SubmitEvent) {
		e.preventDefault();
		customError = '';
		const start = new Date(`${customFrom}T00:00:00Z`);
		const end = new Date(`${customTo}T00:00:00Z`);
		const today = utcDay(new Date());
		if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start || end > today || start < addDays(today, -179)) return void (customError = 'Choose a start and an end within the last 180 UTC days.');
		if ((end.getTime() - start.getTime()) / 86_400_000 >= 90) return void (customError = 'Select a range of 90 days or fewer.');
		custom = { start, end };
		void load(header());
	}
	function chooseDimension(d: string) {
		dimension = d;
		if (segment !== 'all') {
			segment = 'all';
			void load(header());
		}
	}
	function chooseSegment(v: string) {
		segment = v;
		void load(header());
	}

	// version comparisons (_versionTable): the newest three version segments, loaded once per selection
	$effect(() => {
		if (status.kind !== 'ok' || versions !== null || !['retention', 'funnel', 'insights'].includes(section)) return;
		const s = status.sel;
		const keys = s.report.segments.filter((v) => v.startsWith('version~')).sort((a, b) => compareVersions(b, a));
		versionKeys = keys;
		if (keys.length < 2 || !repo) return;
		const r = repo;
		versions = [];
		Promise.all(keys.slice(0, 3).map((k) => r.load(s.report.header, k, s.start, s.end)))
			.then((x) => (versions = x))
			.catch(() => (versions = 'error'));
	});

	interface Metric {
		label: string;
		value: string;
		description: string;
		change: string | null;
	}
	function metric(label: string, value: number | null, description: string, format: (v: number) => string = integer, previous: number | null = null): Metric {
		const change = value !== null && previous !== null && previous > 0 ? (value - previous) / previous : null;
		return { label, value: value === null ? '-' : format(value), description, change: change === null ? null : `${change >= 0 ? '+' : ''}${percent(change)} vs prior period` };
	}
	const pct = (v: number) => percent(v);
	const dur = (v: number) => duration(v);
	const money = (v: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v / 100);

	function overview(s: Selection): Metric[] {
		const r = s.report;
		const end = s.end;
		const today = utcDay(new Date());
		const hasWindow = r.hasCoverage(end, end);
		const prevEnd = addDays(s.start, -1);
		const cur = s.daily;
		const prior = s.previousDaily;
		const point = (label: string, key: string, description: string, days = 1) => {
			const comparable = s.comparable && r.hasCoverage(addDays(prevEnd, -(days - 1)), prevEnd);
			const available = hasWindow && r.hasCoverage(addDays(end, -(days - 1)), end);
			return metric(label, available ? r.count(end, key) : null, description, integer, comparable ? r.count(prevEnd, key) : null);
		};
		return [
			...(segment === 'all' ? [metric('Total users', typeof r.header.totalProfiles === 'number' ? r.header.totalProfiles : null, 'Current Firestore account profiles across all versions.')] : []),
			metric('New users today', r.hasCoverage(today, today) ? r.count(today, 'registered') : null, 'Firebase accounts created today and observed by analytics so far.'),
			point('Daily active users', 'dau', 'Distinct users active on the final UTC day.'),
			point('Weekly active users', 'wau', 'Distinct users active on the final UTC day or the six preceding days.', 7),
			point('Monthly active users', 'mau', 'Distinct users active in the final 30 UTC days.', 30),
			metric('DAU / MAU', r.hasCoverage(addDays(end, -29), end) ? metricRate(r.count(end, 'dau'), r.count(end, 'mau')) : null, 'Daily active users divided by 30-day active users.', pct),
			...[1, 7, 30].map((o) => metric(`Day ${o} retention`, r.retention(s.start, end, 'account', o, false).rate, `Share of eligible registered users who opened Fluly on exact Day ${o}.`, pct, s.previousRetention(o)?.rate ?? null)),
			metric('Average learning time', per(cur, 'learningTime', 'learners'), 'Measured foreground seconds divided by learner-days.', dur, per(prior, 'learningTime', 'learners')),
			metric('Lessons completed', cur.lessonCompleted ?? 0, 'Completed lesson attempts in the range.', integer, s.comparable ? (prior.lessonCompleted ?? 0) : null),
			metric('Onboarding completion', per(s.funnel, 'completed', 'started'), 'Share of onboarding starters who finished within seven UTC dates, including their start date.', pct, per(s.previousFunnel, 'completed', 'started')),
			metric('Premium conversion', per(cur, 'converted', 'conversionEligible'), 'Registered users with a verified paid purchase in the first seven UTC dates.', pct, per(prior, 'converted', 'conversionEligible')),
			metric('New registrations', cur.registered ?? 0, 'Observed new accounts in the selected range.'),
			point('Returning users', 'returning', 'Distinct active users on the final day who were already seen on an earlier date.'),
			metric('Sessions per active user', perWindow(s, 'sessions30'), 'Completed foreground sessions per distinct active user over the final 30 UTC days.', decimal),
			metric('Average session', per(cur, 'sessionSeconds', 'sessions'), 'Foreground duration per completed session.', dur),
			metric('Median session', AnalyticsReport.medianSession(cur), 'Estimated midpoint of completed foreground sessions, using duration buckets.', dur),
			metric('Days active per user', perWindow(s, 'activeDays30'), 'Mean active days per active user over the final 30 UTC days.', decimal)
		];
	}
	function health(h: Json): Metric[] {
		const n = (k: string) => (typeof h[k] === 'number' ? (h[k] as number) : null);
		return [
			metric('Premium accounts', n('active'), 'Current profiles flagged as Premium.'),
			metric('Expiring in seven days', n('expiring'), 'Premium accounts with expiry in the next seven days.'),
			metric('Expired with Premium flag', n('expired'), 'Profiles whose entitlement needs reconciliation.'),
			metric('Lifetime or no expiry', n('noExpiry'), 'Profiles with a Premium flag and no expiry timestamp.'),
			metric('Recorded promo revenue', n('promoCents'), 'Claimed promo code amounts, converted from USD cents.', money)
		];
	}
	function learningMetrics(s: Selection): Metric[] {
		const t = s.daily;
		return [
			metric('Lessons started', t.lessonStarted ?? 0, 'Reader attempts started in this period.'),
			metric('Lessons completed', t.lessonCompleted ?? 0, 'Reader attempts completed in this period.'),
			metric('Lessons abandoned', t.lessonAbandoned ?? 0, 'Reader attempts exited without completion.'),
			metric('Lesson completion rate', per(t, 'lessonCompleted', 'lessonStarted'), 'Completions divided by starts in this period. Attempts can cross the date boundary.', pct),
			metric('Lessons per active user', perWindow(s, 'lessons30'), 'Completed lessons per distinct active user over the final 30 UTC days.', decimal),
			metric('Video completion rate', per(t, 'videoCompleted', 'videoStarted'), 'Completed videos divided by playback starts in this period.', pct),
			metric('Learning frequency', perWindow(s, 'learningDays30'), 'Mean learning days per active user over the final 30 UTC days.', decimal),
			metric('Time to first learning', per(t, 'firstLearningSeconds', 'firstLearningCount'), 'Mean time after registration among users who learned within the first seven UTC dates.', dur),
			metric('Time to first lesson', per(t, 'firstLessonSeconds', 'firstLessonCount'), 'Mean time after registration among users who completed a lesson within the first seven UTC dates.', dur),
			metric('Did not start learning', per(t, 'neverLearned', 'onboardingEligible'), 'Share of eligible registrants with no meaningful learning within their first seven UTC dates.', pct)
		];
	}
	function insights(s: Selection): string[] {
		const r = s.report;
		const out: string[] = [];
		const cur = r.retention(s.start, s.end, 'account', 7, false);
		const prior = s.previousRetention(7);
		if (cur.eligible >= MINIMUM_INSIGHT_SAMPLE && prior && prior.eligible >= MINIMUM_INSIGHT_SAMPLE) {
			const c = cur.rate! - prior.rate!;
			if (Math.abs(c) >= 0.05) out.push(`Day 7 app retention ${c > 0 ? 'rose' : 'fell'} by ${points(Math.abs(c))} versus the previous period. The periods had ${cur.eligible} and ${prior.eligible} eligible accounts.`);
		}
		const d = largestDrop(s.funnel);
		if (d && d.rate >= 0.15) out.push(`${d.label} had the highest onboarding drop-off among steps with at least 30 entrants (${percent(d.rate)} of ${d.entrants}).`);
		const lesson = r.comparison(s.start, s.end, 'account', 'lessonCompleted', false);
		if (lesson.acted.eligible >= MINIMUM_INSIGHT_SAMPLE && lesson.control.eligible >= MINIMUM_INSIGHT_SAMPLE) {
			const diff = lesson.acted.rate! - lesson.control.rate!;
			if (diff >= 0.05) out.push(`Accounts with a Day 0 lesson completion had ${points(diff)} higher Day 7 app retention. The groups had ${lesson.acted.eligible} and ${lesson.control.eligible} eligible accounts.`);
		}
		const eligible = s.daily.onboardingEligible ?? 0;
		const completed = s.daily.firstLessonCount ?? 0;
		if (eligible >= MINIMUM_INSIGHT_SAMPLE && completed / eligible < 0.5) out.push(`${percent(1 - completed / eligible)} of ${integer(eligible)} eligible new accounts recorded no completed lesson within their first seven UTC dates.`);
		if (Array.isArray(versions) && versions.length >= 2) {
			const a = versions[0].totals(s.start, s.end, 'funnel');
			const b = versions[1].totals(s.start, s.end, 'funnel');
			if ((a.started ?? 0) >= MINIMUM_INSIGHT_SAMPLE && (b.started ?? 0) >= MINIMUM_INSIGHT_SAMPLE) {
				const c = per(a, 'completed', 'started')! - per(b, 'completed', 'started')!;
				if (Math.abs(c) >= 0.05) out.push(`Version ${segmentLabel(versionKeys[0])} had ${points(Math.abs(c))} ${c > 0 ? 'higher' : 'lower'} onboarding completion than ${segmentLabel(versionKeys[1])} in this range, with ${integer(a.started ?? 0)} and ${integer(b.started ?? 0)} starters.`);
			}
		}
		return out;
	}
	const dates = (s: Selection) => [...s.report.dates(s.start, s.end)];
	function cell(r: AnalyticsReport, day: Date, offset: number): { text: string; alpha: number; detail: string | null } {
		const c: RetentionCount = r.retention(day, day, cohort, offset, learning);
		const pending = r.hasCoverage(day, day) && r.cohortSize(day, cohort) > 0 && addDays(day, offset) > r.closed;
		if (c.rate === null) return { text: pending ? 'Pending' : '-', alpha: 0, detail: null };
		return { text: percent(c.rate), alpha: 0.07 + c.rate * 0.34, detail: `${integer(c.retained)} returned out of ${integer(c.eligible)} eligible users.` };
	}
	const segmentValues = $derived(status.kind === 'ok' ? status.sel.report.segments.filter((v) => v.startsWith(`${dimension}~`)) : []);
	const asOf = $derived(status.kind === 'ok' && typeof status.sel.report.header.asOf === 'number' ? new Date(status.sel.report.header.asOf as number) : null);
	const fmtAsOf = (d: Date) => `${d.toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}, ${d.toISOString().slice(11, 16)}`;
</script>

{#snippet grid(items: Metric[])}
	<ul class="metrics">
		{#each items as m (m.label)}
			<li class="metric" title={m.description} data-testid="an-metric">
				<span>{m.label}</span><b>{m.value}</b>{#if m.change}<small>{m.change}</small>{/if}
				<span class="sr">{m.description}</span>
			</li>
		{/each}
	</ul>
{/snippet}
{#snippet cohortOptions()}
	<div class="row">
		<label>Cohort<select bind:value={cohort}><option value="install">First launch</option><option value="account">Registered users</option></select></label>
		<label>Return activity<select value={learning ? 'learning' : 'app'} onchange={(e) => (learning = (e.currentTarget as HTMLSelectElement).value === 'learning')}><option value="app">Opened the app</option><option value="learning">Practised or learned</option></select></label>
	</div>
{/snippet}
{#snippet versionTable(s: Selection, funnel: boolean)}
	{#if versionKeys.length < 2}
		<p>At least two instrumented app versions are needed.</p>
	{:else if versions === 'error'}
		<p>Version comparisons are unavailable.</p>
	{:else if versions === null || versions.length === 0}
		<p role="status">Loading...</p>
	{:else}
		<div class="scroll">
			<table>
				<thead><tr>{#each funnel ? ['App version', 'Started', 'Finished', 'Rate'] : ['App version', 'Day 1', 'Day 7', 'Day 30'] as h (h)}<th>{h}</th>{/each}</tr></thead>
				<tbody>
					{#each versions as v, i (i)}
						<tr>
							<td>{segmentLabel(versionKeys[i])}</td>
							{#if funnel}
								{@const t = v.totals(s.start, s.end, 'funnel')}
								<td>{integer(t.started ?? 0)}</td><td>{integer(t.completed ?? 0)}</td><td>{percent(per(t, 'completed', 'started'))}</td>
							{:else}
								{#each [1, 7, 30] as d (d)}<td>{rateWithCount(v.retention(s.start, s.end, cohort, d, learning))}</td>{/each}
							{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
{/snippet}

{#if status.kind === 'loading'}
	<p role="status">Loading...</p>
{:else if status.kind === 'not-deployed'}
	<div class="notice" role="note" data-testid="an-not-deployed">
		<p><b>Analytics backend not deployed.</b> No report is published yet (<code>analyticsDashboard/current</code> does not exist), so the product analytics dashboard cannot be shown. It appears here once the analytics functions publish their first report.</p>
		<p>Below: the client-side {initial === 'retention' ? 'retention' : 'overview'} of the released app, computed from today's data.</p>
		<Button variant="quiet" onclick={() => load()}>Refresh</Button>
	</div>
	<LegacyTabs kind={initial === 'retention' ? 'retention' : 'overview'} />
{:else if status.kind === 'denied'}
	<p role="alert" data-testid="an-denied">A verified administrator account is required. <Button variant="quiet" onclick={() => load()}>Refresh</Button></p>
{:else if status.kind === 'error'}
	<p role="alert" data-testid="an-error">Analytics could not be loaded. <Button variant="quiet" onclick={() => load()}>Refresh</Button></p>
{:else}
	{@const s = status.sel}
	{@const r = s.report}
	{@const covered = !(s.end < r.first) && !(s.start > r.today)}
	<section class="dash" data-testid="an-dashboard">
		<div class="row"><h2>Product analytics</h2><Button variant="quiet" onclick={() => load()}>Refresh report</Button></div>
		<p>UTC calendar days{#if asOf} · Updated {fmtAsOf(asOf)} UTC{/if}</p>
		<p>Instrumented data since {String(r.header.coverageStart ?? '')}. Earlier activity is unavailable.</p>
		<div class="row">
			<label>Date range<select value={period} onchange={(e) => choosePeriod((e.currentTarget as HTMLSelectElement).value)} data-testid="an-period">{#each PERIODS as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
			<label>Segment by<select value={dimension} onchange={(e) => chooseDimension((e.currentTarget as HTMLSelectElement).value)}><option value="all">Everyone</option>{#each DIMENSIONS as [k, l] (k)}<option value={k}>{l}</option>{/each}</select></label>
			{#if dimension !== 'all'}
				<label>{DIMENSIONS.find((d) => d[0] === dimension)?.[1]}<select value={segmentValues.includes(segment) ? segment : 'all'} onchange={(e) => chooseSegment((e.currentTarget as HTMLSelectElement).value)}><option value="all">All</option>{#each segmentValues as v (v)}<option value={v}>{segmentLabel(v)}</option>{/each}</select></label>
			{/if}
		</div>
		{#if period === 'custom'}
			<form class="row" onsubmit={applyCustom}>
				<label>From (UTC)<input type="date" bind:value={customFrom} /></label>
				<label>To (UTC)<input type="date" bind:value={customTo} /></label>
				<Button type="submit" variant="primary">Apply</Button>
				{#if customError}<p role="alert">{customError}</p>{/if}
			</form>
		{/if}
		<p>{analyticsDate(s.start)} to {analyticsDate(s.end)}</p>
		{#if !r.hasCoverage(s.start, s.end) && covered}<p>Available from {analyticsDate(r.first)} for this range.</p>{/if}
		{#if s.end.getTime() === utcDay(new Date()).getTime()}<p>Today is in progress. Cohort results use completed UTC days.</p>{/if}
		<div class="row" role="tablist" aria-label="Analytics sections">
			{#each SECTIONS as [k, l] (k)}<button type="button" role="tab" class="chip" aria-selected={section === k} onclick={() => (section = k)} data-testid={`an-sec-${k}`}>{l}</button>{/each}
		</div>
		{#if !covered}
			<p data-testid="an-no-data">No published data for these dates.</p>
		{:else if section === 'overview'}
			{@render grid(overview(s))}
			<LineChart title="Daily active users" series={[{ label: 'Daily active users', values: dates(s).map((d) => (r.hasCoverage(d, d) ? r.count(d, 'dau') : null)) }]} labels={dates(s).map(dayLabel)} />
			{#if segment === 'all' && r.header.premiumHealth && typeof r.header.premiumHealth === 'object'}
				{@const h = r.header.premiumHealth as Json}
				<h3>Premium account health</h3>
				{@render grid(health(h))}
				{#if h.sources && typeof h.sources === 'object'}
					<table><thead><tr><th>Entitlement source</th><th>Premium accounts</th></tr></thead><tbody>{#each Object.entries(h.sources as Json) as [k, v] (k)}<tr><td>{k.replaceAll('_', ' ')}</td><td>{integer(Number(v) || 0)}</td></tr>{/each}</tbody></table>
				{/if}
			{/if}
		{:else if section === 'retention'}
			{@render cohortOptions()}
			<p>A cohort groups users by their first launch or account creation date. Each column counts the share that returned on that exact UTC day.</p>
			<LineChart title="Retention curve" fraction series={[{ label: 'Retention', values: RETENTION_OFFSETS.map((o) => r.retention(s.start, s.end, cohort, o, learning).rate) }]} labels={RETENTION_OFFSETS.map((o) => `D${o}`)} />
			<h3>Cohort heatmap</h3>
			<p>Each percentage shows the retained and eligible counts on hover or focus. Pending means the return day is still open. A dash means no eligible data.</p>
			<div class="scroll">
				<table data-testid="an-heatmap">
					<thead><tr><th>Cohort UTC</th>{#each RETENTION_OFFSETS as o (o)}<th>Day {o}</th>{/each}</tr></thead>
					<tbody>
						{#each dates(s).reverse() as d (d.getTime())}
							<tr>
								<td>{analyticsDate(d)}</td>
								{#each RETENTION_OFFSETS as o (o)}
									{@const c = cell(r, d, o)}
									<td>{#if c.detail}<!-- svelte-ignore a11y_no_noninteractive_tabindex (focus shows the counts, as Flutter's tooltip does) --><span class="heat" style={`--a:${c.alpha}`} title={c.detail} tabindex="0" aria-label={`${analyticsDate(d)} Day ${o}: ${c.text}. ${c.detail}`}>{c.text}</span>{:else}{c.text}{/if}</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<LineChart title="Day 7 across cohorts" fraction series={[{ label: 'Day 7', values: dates(s).map((d) => r.retention(d, d, cohort, 7, learning).rate) }]} labels={dates(s).map(dayLabel)} />
			<h3>Compare app versions</h3>
			{@render versionTable(s, false)}
		{:else if section === 'funnel'}
			{@const t = s.funnel}
			{@const step = largestDrop(t)}
			<h3>Onboarding funnel</h3>
			<p>Tracks the first seven UTC dates after onboarding begins. Steps use their own entrants so sign-in shortcuts and guest paths can skip steps. Time is the measured time before a completed step.</p>
			{#if step}<p>Largest measured drop-off is at {step.label} ({percent(step.rate)}).</p>{/if}
			{#if (t.started ?? 0) === 0}
				<p>No onboarding cohorts have finished the observation window in this range.</p>
			{:else}
				<div class="scroll">
					<table data-testid="an-funnel">
						<thead><tr>{#each ['Step', 'Entered', 'Completed', 'Conversion', 'Drop-off', 'Avg. time'] as h (h)}<th>{h}</th>{/each}</tr></thead>
						<tbody>{#each STEPS as [k, l] (k)}<tr><td>{l}</td><td>{integer(t[`${k}_view`] ?? 0)}</td><td>{integer(t[`${k}_complete`] ?? 0)}</td><td>{percent(per(t, `${k}_complete`, `${k}_view`))}</td><td>{percent(drop(t, k))}</td><td>{duration(per(t, `${k}_seconds`, `${k}_complete`))}</td></tr>{/each}</tbody>
					</table>
				</div>
			{/if}
			<h3>Compare app versions</h3>
			{@render versionTable(s, true)}
		{:else if section === 'learning'}
			{@const t = s.daily}
			{@render grid(learningMetrics(s))}
			<LineChart title="Daily learning time in minutes" series={[{ label: 'Minutes', values: dates(s).map((d) => (r.hasCoverage(d, d) ? r.count(d, 'learningTime') / 60 : null)) }]} labels={dates(s).map(dayLabel)} />
			<h3>Learning activities by completions</h3>
			<table>
				<thead><tr><th>Activity</th><th>Completions</th></tr></thead>
				<tbody>
					{#each [['Completed lessons', t.lessonCompleted ?? 0], ['Completed mini lessons', t.miniCompleted ?? 0], ['Practice sessions', t.practiceCompleted ?? 0], ['Vocabulary reviews', t.vocabularyReviewed ?? 0], ['Completed videos', t.videoCompleted ?? 0]].sort((a, b) => Number(b[1]) - Number(a[1])) as [l, v] (l)}<tr><td>{l}</td><td>{integer(Number(v))}</td></tr>{/each}
				</tbody>
			</table>
		{:else if section === 'behavior'}
			{@render cohortOptions()}
			<p>Compare actions observed on cohort Day 0 with return on exact Day 7. The figures describe associations. Differences can reflect who chooses each action.</p>
			<div class="scroll">
				<table data-testid="an-behavior">
					<thead><tr><th>Day 0 behaviour</th><th>Did it</th><th>Did not</th><th>Difference</th></tr></thead>
					<tbody>
						{#each BEHAVIORS as [k, l] (k)}
							{@const c = r.comparison(s.start, s.end, cohort, k, learning)}
							{@const enough = c.acted.eligible >= MINIMUM_INSIGHT_SAMPLE && c.control.eligible >= MINIMUM_INSIGHT_SAMPLE}
							<tr><td>{l}</td><td>{rateWithCount(c.acted)}</td><td>{rateWithCount(c.control)}</td><td>{enough ? points(c.acted.rate! - c.control.rate!) : 'Small sample'}</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
			<p>A difference is shown when both groups have at least 30 eligible users. Premium requires an observed verified plan.</p>
		{:else}
			{@const found = insights(s)}
			<h3>Insights</h3>
			<p>Findings use observed counts and minimum sample sizes. Associations describe the measured groups.</p>
			<ul data-testid="an-insights">
				{#if found.length === 0}<li>No findings meet the thresholds for this range.</li>{/if}
				{#each found as m (m)}<li>{m}</li>{/each}
			</ul>
		{/if}
	</section>
{/if}

<style>
	.dash {
		display: grid;
		gap: var(--space-2);
	}
	h2,
	h3,
	p {
		margin: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: end;
	}
	label {
		display: grid;
		gap: var(--space-1);
	}
	select,
	input {
		padding: var(--space-1) var(--space-2);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.chip {
		padding: var(--space-1) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 999px;
	}
	.chip[aria-selected='true'] {
		font-weight: 800;
		border-color: var(--c-accent, #2e7d32);
	}
	.metrics {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(10.5rem, 1fr));
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.metric {
		display: grid;
		gap: 2px;
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.metric b {
		font-size: 1.4rem;
	}
	.metric small {
		color: var(--c-muted);
	}
	.scroll {
		overflow-x: auto;
	}
	table {
		border-collapse: collapse;
	}
	th,
	td {
		padding: var(--space-1) var(--space-2);
		text-align: start;
		white-space: nowrap;
		border-block-end: 1px solid var(--c-border);
	}
	.heat {
		display: inline-block;
		padding: 2px 6px;
		border-radius: 6px;
		background: color-mix(in srgb, var(--c-accent, #2e7d32) calc(var(--a) * 100%), transparent);
	}
	.notice {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
</style>
