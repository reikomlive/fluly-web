<script lang="ts">
	// StreakOverviewCard: the streak, the last seven days, rest-day planning (Plan a rest day) and the coin repair (Restore for N coins).
	// The writes are StreakTracker.planRestDay and StreakTracker.repairWithCoins (one Firestore transaction each, the same documents as Flutter).
	import { STREAK_CONFIG, type StreakDayStatus, type StreakSummary } from '$lib/domain/streak';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { summary, onchange }: { summary: StreakSummary; onchange: () => void | Promise<void> } = $props();
	const t = i18n.t;

	let confirmRepair = $state(false);
	let pickRest = $state(false);
	let restValue = $state('');
	let busy = $state(false);
	let message = $state('');

	const doc = $derived(session.profile?.doc ?? {});
	const isPremium = $derived(session.profile?.isPremium === true);
	const coins = $derived(Math.floor(typeof (doc.wallet as { coins?: unknown } | undefined)?.coins === 'number' ? (doc.wallet as { coins: number }).coins : 0));
	const cost = STREAK_CONFIG.repairCoinCost;
	const repairable = $derived(summary.status === 'brokenRepairable');

	const pad = (n: number) => String(n).padStart(2, '0');
	const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	const dayStart = (offset: number) => {
		const n = new Date();
		return new Date(n.getFullYear(), n.getMonth(), n.getDate() + offset);
	};
	const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(i18n.locale, { weekday: 'short' });

	const STATUS_TEXT: Record<string, string> = {
		none: 'One short session can start a streak.',
		safeToday: 'You practiced today. Nice work.',
		atRisk: 'A short session today keeps your streak going.',
		frozen: 'A freeze protected a missed day. Practice today when ready.',
		brokenRepairable: 'Your previous streak can still be restored.'
	};
	const statusText = $derived(summary.status === 'broken' ? t('Your previous streak was {days} days. Start again when ready.', { days: summary.previousStreak }) : t(STATUS_TEXT[summary.status]));
	const DAY: Record<StreakDayStatus, string> = { practiced: 'Practiced', freeze: 'Freeze used', grace: 'Grace day', repair: 'Repaired', rest: 'Rest day', missed: 'Missed' };
	const dayStatus = (s: StreakDayStatus | null) => (s ? t(DAY[s]) : t('No practice'));
	const MARK: Record<string, string> = { practiced: '✓', freeze: '❄', grace: '♥', repair: '↺', rest: '☺', missed: '−' };

	async function restore() {
		confirmRepair = false;
		busy = true;
		message = '';
		const { currentStreakUser, getStreakTracker } = await import('$lib/features/streak');
		const user = currentStreakUser();
		const result = user ? await getStreakTracker().repairWithCoins(user) : null;
		busy = false;
		if (result) {
			const wallet = (doc.wallet as Record<string, unknown> | undefined) ?? {};
			session.mergeProfileDoc({ streakDays: result.state.current, wallet: { ...wallet, coins: result.coinsLeft } });
			// Dart: ProductAnalytics.streakRepaired(free: isPremium) goes to Firebase Analytics, which the web does not use.
		} else {
			message = t('The repair window ended or you need more coins.');
		}
		await onchange();
	}

	async function saveRest() {
		const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(restValue);
		if (!m) return;
		pickRest = false;
		busy = true;
		const { currentStreakUser, getStreakTracker } = await import('$lib/features/streak');
		const user = currentStreakUser();
		const saved = user ? await getStreakTracker().planRestDay(user, new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : false;
		busy = false;
		message = saved ? t('Rest day planned. It will protect your streak without adding a day.') : t('You can plan up to two rest days per week.');
		if (saved) await onchange();
	}
</script>

<div class="card" data-testid="pg-streak">
	<div class="head">
		<h2>{t('Daily streak')}</h2>
		<span class="chip" aria-label={t('Freeze inventory: {count}', { count: summary.freezes })}>&#10052; {summary.freezes === 1 ? t('1 freeze') : t('{count} freezes', { count: summary.freezes })}</span>
	</div>
	<p class="now"><span class="big" data-testid="pg-streak-current">{summary.current}</span> <b>{t('{count}-day streak', { count: summary.current })}</b></p>
	<p role="status" data-testid="pg-streak-status" data-status={summary.status}>{statusText}</p>
	<p class="meta">
		<b data-testid="pg-week">{t('{done}/{goal} days in the last week', { done: summary.weekPracticed, goal: summary.weeklyTarget })}</b>
		<span>{t('Best: {days}', { days: summary.longest })}</span>
		{#if summary.nextMilestone}<span>{t('Next: {days}', { days: summary.nextMilestone })}</span>{/if}
		<span class="sr"><span data-testid="pg-streak-longest">{summary.longest}</span> <span data-testid="pg-streak-freezes">{summary.freezes}</span></span>
	</p>
	<ol class="week">
		{#each summary.week as d (d.localDate)}
			<li data-status={d.status ?? 'none'} data-testid="pg-day" aria-label={`${dayLabel(d.localDate)}, ${d.localDate}, ${dayStatus(d.status)}`}>
				<span class="dl">{dayLabel(d.localDate)}</span>
				<span class="dot" aria-hidden="true">{MARK[d.status ?? ''] ?? '○'}</span>
			</li>
		{/each}
	</ol>
	<div class="end"><Button variant="quiet" onclick={() => ((restValue = keyOf(dayStart(1))), (pickRest = true))} disabled={busy} data-testid="pg-rest">{t('Plan a rest day')}</Button></div>
	{#if summary.previousStreak > 0}<p class="muted" data-testid="pg-previous">{t('Previous streak: {days} days', { days: summary.previousStreak })}</p>{/if}
	{#if repairable}
		<Button onclick={() => (confirmRepair = true)} disabled={busy} data-testid="pg-repair">{t('Restore for {coins} coins', { coins: cost })}</Button>
	{/if}
	{#if message}<p role="status" data-testid="pg-streak-message">{message}</p>{/if}
</div>

{#if confirmRepair}
	<Modal title={t('Restore your streak?')} onclose={() => (confirmRepair = false)} testid="pg-repair-dialog">
		<p>
			{isPremium
				? t('Included with Premium. Restore your previous {days}-day run.', { days: summary.previousStreak })
				: t('Use {coins} coins to restore your previous {days}-day run. You have {balance}.', { coins: cost, days: summary.previousStreak, balance: coins })}
		</p>
		<div class="end">
			<Button variant="quiet" onclick={() => (confirmRepair = false)}>{t('Not now')}</Button>
			<Button variant="primary" onclick={restore} data-testid="pg-repair-yes">{t('Restore')}</Button>
		</div>
	</Modal>
{/if}

{#if pickRest}
	<Modal title={t('Choose a future rest day')} onclose={() => (pickRest = false)} testid="pg-rest-dialog">
		<input type="date" bind:value={restValue} min={keyOf(dayStart(1))} max={keyOf(dayStart(28))} aria-label={t('Choose a future rest day')} data-testid="pg-rest-date" />
		<div class="end">
			<Button variant="quiet" onclick={() => (pickRest = false)}>{t('Cancel')}</Button>
			<Button variant="primary" onclick={saveRest} data-testid="pg-rest-save">{t('Save')}</Button>
		</div>
	</Modal>
{/if}

<style>
	.card {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-5, var(--space-4));
		background: linear-gradient(135deg, var(--c-surface), var(--c-surface-elevated));
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
	}
	h2,
	p {
		margin: 0;
	}
	.head,
	.end {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	.end {
		justify-content: flex-end;
		margin-block-start: var(--space-2);
	}
	.chip {
		padding: 0.2rem 0.7rem;
		background: var(--c-accent-soft);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		font-size: 0.8125rem;
		font-weight: 600;
	}
	.big {
		font-size: 2.5rem;
		font-weight: 800;
		color: var(--c-gold);
		line-height: 1;
	}
	.now {
		display: flex;
		align-items: baseline;
		gap: var(--space-2);
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		font-size: 0.875rem;
	}
	.muted {
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.week {
		display: flex;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.week li {
		display: grid;
		flex: 1;
		justify-items: center;
		gap: var(--space-1);
	}
	.dl {
		color: var(--c-muted);
		font-size: 0.75rem;
	}
	.dot {
		display: grid;
		place-items: center;
		inline-size: 1.875rem;
		block-size: 1.875rem;
		border-radius: 50%;
		border: 2px solid var(--c-border);
		font-size: 0.9375rem;
	}
	li[data-status='practiced'] .dot {
		background: var(--c-accent-grad, var(--c-accent));
		border-color: transparent;
		color: var(--c-accent-text);
		box-shadow: var(--c-glow);
	}
	li[data-status='freeze'] .dot,
	li[data-status='grace'] .dot,
	li[data-status='rest'] .dot,
	li[data-status='repair'] .dot {
		border-style: dashed;
	}
	li[data-status='missed'] .dot {
		border-color: var(--c-error);
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
