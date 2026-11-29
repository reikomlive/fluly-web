<script lang="ts">
	// StreakTracker.showDailyReminder (SmartFabSnackbar): once per visit to the home, half a second after a signed-in person with both languages set
	// has landed, unless they already practiced today or two reminders were shown today. Dismisses itself after 8 seconds.
	import { onMount } from 'svelte';
	import { resetLabel } from '$lib/domain/social';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import type { DailyReminder } from './streak-tracker';

	const t = i18n.t;
	let reminder = $state<DailyReminder | null>(null);
	let hint = $state(false);
	let attempted = false;
	let timer: ReturnType<typeof setTimeout> | undefined;

	$effect(() => {
		const p = session.profile;
		if (attempted || session.status !== 'signed-in' || !p || !p.currentLanguage || !p.nativeLanguage) return;
		attempted = true;
		timer = setTimeout(async () => {
			const { currentStreakUser, getStreakTracker } = await import('./index');
			const user = currentStreakUser();
			const shown = user ? getStreakTracker().dailyReminder(user) : null;
			if (!shown) return;
			reminder = shown;
			timer = setTimeout(() => (reminder = null), 8000);
		}, 500);
	});
	onMount(() => () => clearTimeout(timer));

	function practice() {
		reminder?.opened();
		reminder = null;
		hint = true;
		timer = setTimeout(() => (hint = false), 4000);
	}
</script>

{#if reminder}
	<div class="rem" role="status" data-testid="daily-reminder">
		<div class="text">
			<strong data-testid="rem-title">
				{reminder.streakDays > 0 ? t('A little practice keeps your {days}-day streak going', { days: String(reminder.streakDays) }) : t('Ready for a short practice today?')}
			</strong>
			<span>{t('Your day ends in {time}', { time: resetLabel(new Date()) })}</span>
		</div>
		<Button variant="primary" onclick={practice} data-testid="rem-practice">{t('Practice Now')}</Button>
		<button type="button" class="x" aria-label={t('Close')} onclick={() => (reminder = null)} data-testid="rem-close">&times;</button>
	</div>
{:else if hint}
	<div class="rem" role="status" data-testid="rem-hint">{t('Choose a short lesson')}</div>
{/if}

<style>
	.rem {
		position: fixed;
		inset-inline: var(--space-3);
		inset-block-end: var(--space-3);
		z-index: 20;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-3);
		max-inline-size: 32rem;
		margin-inline: auto;
		padding: var(--space-3) var(--space-4);
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.2);
	}
	.text {
		display: grid;
		flex: 1 1 14rem;
		gap: 2px;
	}
	.x {
		min-inline-size: 2.75rem;
		min-block-size: 2.75rem;
		font: inherit;
		font-size: 1.4rem;
		color: var(--c-muted);
		cursor: pointer;
		background: none;
		border: 0;
	}
</style>
