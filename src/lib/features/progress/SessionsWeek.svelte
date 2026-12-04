<script lang="ts">
	// Flutter's current-language card header (progress_screen.dart _buildCurrentLanguageCard): "Sessions this week", a "{completed}/{goal} days"
	// chip against a goal of 4 days, and one marker per weekday. The days come from the weekly chart's activity log read: nothing is fetched here.
	import { dateId, emptyWeek, type DayData } from '$lib/domain/weekly-activity';
	import { i18n } from '$lib/state/i18n.svelte';

	let { days }: { days: DayData[] | null } = $props();
	const t = i18n.t;
	const GOAL = 4;
	const completed = $derived(days ? days.filter((d) => d.hasSession).length : 0);
	// Before the log arrives (or when it fails) the seven markers are shown empty; once loaded, a day up to today without a session is a miss.
	const todayId = $derived(dateId(new Date()));
	const cells = $derived(
		(days ?? emptyWeek(new Date())).map((d) => ({
			id: d.id,
			short: d.date.toLocaleDateString(undefined, { weekday: 'short' }),
			long: d.date.toLocaleDateString(undefined, { weekday: 'long' }),
			active: !!days && d.hasSession,
			miss: !!days && !d.hasSession && d.id <= todayId,
			today: d.id === todayId
		}))
	);
</script>

<div class="sw" data-testid="sessions-week">
	<div class="head">
		<h2>{t('Sessions this week')}</h2>
		<span class="chip" data-testid="sw-chip">{days ? t('{completed}/{goal} days', { completed, goal: GOAL }) : t('Goal: {goal} days', { goal: GOAL })}</span>
	</div>
	<ul class="days">
		{#each cells as c (c.id)}
			<li class:today={c.today} data-testid="sw-day" data-state={c.active ? 'done' : c.miss ? 'missed' : 'open'}>
				<span class="dot" class:done={c.active} class:miss={c.miss} aria-hidden="true">{c.active ? '✓' : c.miss ? '×' : ''}</span>
				<span class="sr">{c.long}{c.active ? `, ${t('Session complete')}` : c.miss ? `, ${t('No session')}` : ''}</span>
				<span class="d" aria-hidden="true">{c.short}</span>
			</li>
		{/each}
	</ul>
</div>

<style>
	.sw {
		display: grid;
		gap: var(--space-3);
		padding-block-end: var(--space-3);
		border-block-end: 1px solid var(--c-border);
	}
	.head {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		justify-content: space-between;
	}
	h2 {
		margin: 0;
		font-size: 0.9375rem;
		font-weight: 800;
	}
	.chip {
		padding: 0.25rem 0.65rem;
		font-size: 0.75rem;
		font-weight: 800;
		background: var(--c-accent-soft);
		border-radius: 999px;
	}
	.days {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: grid;
		justify-items: center;
		gap: 0.3rem;
	}
	.dot {
		display: grid;
		place-items: center;
		inline-size: 2rem;
		block-size: 2rem;
		font-weight: 800;
		color: var(--c-muted);
		border: 1.5px solid color-mix(in srgb, var(--c-accent) 40%, transparent);
		border-radius: 50%;
	}
	.dot.done {
		color: var(--c-accent);
		background: color-mix(in srgb, var(--c-accent) 12%, transparent);
		border-color: var(--c-accent);
	}
	.dot.miss {
		border-color: var(--c-border);
	}
	.d {
		font-size: 0.625rem;
		font-weight: 600;
		color: var(--c-muted);
	}
	.today .d {
		font-weight: 900;
		color: var(--c-text);
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	li {
		position: relative;
	}
</style>
