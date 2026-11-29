<script lang="ts">
	// The released app's Analytics (legacy_analytics_tab.dart) and Retention (retention_tab.dart) tabs, computed in the browser from today's
	// documents, as Flutter does. Shown when the analytics dashboard is not published (see AnalyticsTab.svelte). Data access: data/legacy.ts.
	import { getBackend } from '$lib/firebase/backend';
	import Button from '$lib/ui/Button.svelte';
	import LineChart from './LineChart.svelte';
	import { loadLegacyOverview, loadLegacyRetention, type LegacyOverview } from './data/legacy';
	import type { RetentionRate, RetentionReport } from '$lib/domain/admin-retention';

	let { kind }: { kind: 'overview' | 'retention' } = $props();

	type State<T> = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ok'; value: T };
	let overview = $state.raw<State<LegacyOverview>>({ kind: 'loading' });
	let retention = $state.raw<State<{ report: RetentionReport; truncated: boolean }>>({ kind: 'loading' });

	const message = (e: unknown) => ((e as { code?: string })?.code === 'permission-denied' ? 'A verified administrator account is required.' : 'The data could not be loaded.');
	async function load() {
		const b = await getBackend();
		if (kind === 'overview') {
			overview = { kind: 'loading' };
			overview = await loadLegacyOverview(b).then((value) => ({ kind: 'ok' as const, value }), (e) => ({ kind: 'error' as const, message: message(e) }));
		} else {
			retention = { kind: 'loading' };
			retention = await loadLegacyRetention(b).then((value) => ({ kind: 'ok' as const, value }), (e) => ({ kind: 'error' as const, message: message(e) }));
		}
	}
	$effect(() => void load());

	const pct = (v: number | null) => (v === null ? '-' : `${(v * 100).toFixed(0)}%`);
	const cell = (r: RetentionRate) => `${pct(r.rate)} (n=${r.eligible})`;
	const split = (c: { free: number; premium: number }) => `${c.free} free · ${c.premium} paid`;
	/** DateFormat('E') of the day `6 - i` days ago, in the admin's locale (Flutter uses the device locale too). */
	const weekday = (i: number) => new Date(Date.now() - (6 - i) * 86_400_000).toLocaleDateString('en-US', { weekday: 'short' });
</script>

{#if kind === 'overview'}
	{#if overview.kind === 'loading'}
		<p role="status">Loading...</p>
	{:else if overview.kind === 'error'}
		<p role="alert" data-testid="lg-error">{overview.message} <Button variant="quiet" onclick={load}>Retry</Button></p>
	{:else}
		{@const o = overview.value}
		<section class="legacy" data-testid="lg-overview">
			<h2>Realtime Overview</h2>
			<ul class="tiles">
				<li><span>Total Users</span><b data-testid="lg-total">{o.total}</b></li>
				<li><span>Premium</span><b data-testid="lg-premium">{o.premium}</b></li>
				<li><span>Total Revenue</span><b data-testid="lg-revenue">${o.revenue.toFixed(2)}</b></li>
				<li><span>Active (24h)</span><b data-testid="lg-active">{o.active}</b></li>
			</ul>
			<LineChart title="New Users (Last 7 Days)" testid="lg-new-users" series={[{ label: 'New users', values: o.newUsers }]} labels={o.newUsers.map((_, i) => weekday(i))} />
		</section>
	{/if}
{:else if retention.kind === 'loading'}
	<p role="status">Loading...</p>
{:else if retention.kind === 'error'}
	<p role="alert" data-testid="lg-error">Could not load retention data. {retention.message} If this is a permissions or index error, deploy the latest firestore.rules and firestore.indexes.json. <Button variant="quiet" onclick={load}>Retry</Button></p>
{:else}
	{@const r = retention.value.report}
	{@const base = r.funnel.signups}
	<section class="legacy" data-testid="lg-retention">
		<div class="row"><h2>Retention &amp; Engagement</h2><Button variant="quiet" onclick={load}>Refresh</Button></div>
		<p class="note">{r.trackingStart === null ? 'No activity recorded yet. Data appears once users open an app version that includes the activity heartbeat.' : `Tracking since ${r.trackingStart}. Only users who signed up on or after this day are in the retention numbers.`}</p>
		{#if retention.value.truncated}<p class="note warn" data-testid="lg-truncated">Query caps were hit, so numbers are a lower bound. Move this calculation to a scheduled job.</p>{/if}
		<h3>Active users</h3>
		<ul class="tiles">
			<li><span>DAU (today)</span><b data-testid="lg-dau">{r.dau.total}</b><small>{split(r.dau)}</small></li>
			<li><span>WAU (7d)</span><b>{r.wau.total}</b><small>{split(r.wau)}</small></li>
			<li><span>MAU (30d)</span><b>{r.mau.total}</b><small>{split(r.mau)}</small></li>
			<li><span>Stickiness</span><b>{pct(r.stickiness)}</b><small>DAU / MAU</small></li>
		</ul>
		<h3>Cohort retention</h3>
		<table data-testid="lg-cohorts">
			<thead><tr><th></th><th>Day 1</th><th>Day 7</th><th>Day 30</th></tr></thead>
			<tbody>
				{#each [['All', r.all], ['Free', r.free], ['Paid', r.premium]] as const as [label, s] (label)}
					<tr><th scope="row">{label}</th><td>{cell(s.d1)}</td><td>{cell(s.d7)}</td><td>{cell(s.d30)}</td></tr>
				{/each}
			</tbody>
		</table>
		<p class="note">Share of each signup cohort that opened the app exactly 1 / 7 / 30 days after signup. Segment is the user's current plan. "n" is how many users are old enough to measure.</p>
		<LineChart title="Daily active users (14 days)" series={[{ label: 'Free', values: r.daily.map((d) => d.free) }, { label: 'Paid', values: r.daily.map((d) => d.premium) }]} labels={r.daily.map((d) => d.date.slice(5))} />
		<h3>Signup funnel (tracked cohort)</h3>
		<ul class="funnel">
			{#each [['Signed up', base], ['Came back on a later day', r.funnel.returned], ['Active in last 7 days', r.funnel.activeLast7Days], ['Now paying', r.funnel.premium]] as const as [label, v] (label)}
				<li><span>{label}: {v} ({pct(base === 0 ? null : v / base)})</span><progress max="1" value={base === 0 ? 0 : Math.min(1, v / base)} aria-label={label}></progress></li>
			{/each}
		</ul>
		<h3>Premium health</h3>
		<ul class="tiles">
			<li><span>Paying users</span><b>{r.premiumHealth.total}</b><small>isPremium = true</small></li>
			<li><span>Expiring in 7d</span><b>{r.premiumHealth.expiringIn7Days}</b><small>renewal at risk</small></li>
			<li><span>Lifetime / no expiry</span><b>{r.premiumHealth.noExpiry}</b><small>no end date stored</small></li>
			<li><span>Expired, still premium</span><b>{r.premiumHealth.expiredStillFlagged}</b><small>stale flag: check</small></li>
		</ul>
		<ul class="sources">
			{#each Object.entries(r.premiumHealth.bySource).sort((a, b) => b[1] - a[1]) as [k, v] (k)}<li>{k}: {v}</li>{/each}
		</ul>
	</section>
{/if}

<style>
	.legacy {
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
		align-items: center;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.tiles li {
		display: grid;
		gap: 2px;
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.tiles b {
		font-size: 1.4rem;
	}
	.tiles small,
	.note {
		color: var(--c-muted);
		font-size: 0.85rem;
	}
	.note.warn {
		color: inherit;
		padding: var(--space-2);
		border: 1px solid #b45309;
		border-radius: var(--radius);
	}
	.funnel,
	.sources {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.funnel li {
		display: grid;
		gap: 4px;
	}
	progress {
		inline-size: 100%;
	}
	table {
		border-collapse: collapse;
	}
	th,
	td {
		padding: var(--space-1) var(--space-2);
		text-align: start;
		border-block-end: 1px solid var(--c-border);
	}
</style>
