<script lang="ts">
	// WeeklyActivityChart: XP or minutes per day of this calendar week (users/{uid}/activity_log/{yyyy-MM-dd}).
	import { applyLog, emptyWeek, idsToFetch, type DayData } from '$lib/domain/weekly-activity';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';

	let { uid, onloaded }: { uid: string; onloaded?: (days: DayData[] | null) => void } = $props();
	const t = i18n.t;
	let days = $state.raw<DayData[]>(emptyWeek(new Date()));
	let showXp = $state(false);
	let failed = $state(false);
	$effect(() => {
		const u = uid;
		void getBackend().then((b) => b.getActivityLogs(u, idsToFetch(new Date()))).then((logs) => {
			days = applyLog(emptyWeek(new Date()), logs);
			onloaded?.(days);
		}).catch(() => {
			failed = true;
			onloaded?.(null);
		});
	});
	const totalXp = $derived(days.reduce((s, d) => s + d.xp, 0));
	const totalMinutes = $derived(days.reduce((s, d) => s + d.minutes, 0));
	const active = $derived(days.filter((d) => d.hasSession).length);
	const values = $derived(days.map((d) => (showXp ? d.xp : d.minutes)));
	const max = $derived(Math.max(1, ...values));
	const todayId = $derived(emptyWeek(new Date()).find((d) => d.date.toDateString() === new Date().toDateString())?.id);
	const name = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short' });
</script>

<section class="week" aria-labelledby="wk-h" data-testid="weekly">
	<div class="head">
		<h2 id="wk-h">{t('This Week')}</h2>
		<button type="button" onclick={() => (showXp = !showXp)} aria-pressed={showXp} data-testid="wk-toggle">{showXp ? t('XP') : t('Minutes')}</button>
	</div>
	<p class="muted" data-testid="wk-totals">{totalXp} XP · {totalMinutes} {t('min')} · {t('{count} days active', { count: active })}</p>
	{#if failed}<p role="alert">{t('Could not load.')}</p>{/if}
	<ol class="bars" aria-label={t('This Week')}>
		{#each days as d, i (d.id)}
			<li class:today={d.id === todayId} data-testid="wk-day" data-value={values[i]}>
				<span class="bar" style:block-size={`${Math.round((values[i] / max) * 100)}%`} aria-hidden="true"></span>
				<span class="v">{values[i]}</span>
				<span class="d">{name(d.date)}</span>
			</li>
		{/each}
	</ol>
</section>

<style>
	.week {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	h2,
	p {
		margin: 0;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.muted {
		color: var(--c-muted);
	}
	.bars {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: var(--space-1);
		block-size: 9rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.bars li {
		display: grid;
		grid-template-rows: 1fr auto auto;
		justify-items: center;
		align-items: end;
		text-align: center;
	}
	.bar {
		inline-size: 60%;
		min-block-size: 2px;
		background: var(--c-accent, #7c3aed);
		border-radius: 4px 4px 0 0;
	}
	.today .d {
		font-weight: 800;
	}
	.v,
	.d {
		font-size: 0.75rem;
	}
</style>
