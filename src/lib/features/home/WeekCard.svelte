<script lang="ts">
	// "Your week" (ProgressScreenButton): Monday to Sunday, a tick for every day learned, the flame with "x/7 days". Opens /progress.
	// A day counts when the streak summary has it as practiced, repaired, frozen or in grace (WeeklyDaysLearnedRow.calculateWeekDays).
	import { calculateWeekDays, type WeekDay } from '$lib/domain/week-days';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { currentStreakUser, getStreakTracker } from '$lib/features/streak';

	const t = i18n.t;
	let days = $state<WeekDay[]>(calculateWeekDays({ summary: null, streakDays: 0, hasActivityToday: false }));
	let ready = $state(false);

	// Re-read when the profile's streak fields change (a lesson finished elsewhere updates them).
	const streakDays = $derived(Number(session.profile?.doc.streakDays ?? 0) || 0);
	const lastLogin = $derived(JSON.stringify(session.profile?.doc.lastLoginDate ?? null));
	$effect(() => {
		void streakDays;
		void lastLogin;
		const user = currentStreakUser();
		if (!user) return;
		let off = false;
		void getStreakTracker()
			.summary(user)
			.then((summary) => {
				if (off) return;
				days = calculateWeekDays({ summary, streakDays: user.streakDays, hasActivityToday: getStreakTracker().hasActivityToday(user) });
				ready = true;
			})
			.catch(() => {
				if (!off) ready = true;
			});
		return () => (off = true);
	});

	const done = $derived(days.filter((d) => d.isPracticed).length);
	const narrow = $derived(new Intl.DateTimeFormat(i18n.locale, { weekday: 'narrow' }));
	const long = $derived(new Intl.DateTimeFormat(i18n.locale, { weekday: 'long' }));
	// 2024-01-01 is a Monday
	const label = (i: number, f: Intl.DateTimeFormat) => f.format(new Date(2024, 0, 1 + i));
</script>

<a class="week" href="/progress" data-testid="week-card">
	<span class="head">
		<span class="title">{t('Your week')}</span>
		<svg class="flame" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22c4 0 7-2.8 7-7 0-3-1.6-5-3-6.5-.2 1.600-1 2.600-2 3 .5-3.800-1-7.500-4.500-9.500.2 3-1.500 5-3 7C5 10.500 5 12.500 5 15c0 4.200 3 7 7 7z" /></svg>
		<span class="count" data-testid="week-count">{t('{completed}/{goal} days', { completed: done, goal: 7 })}</span>
	</span>
	<span class="days" class:ready>
		{#each days as d (d.date)}
			<span class="day" class:today={d.isToday} data-testid={`week-day-${d.index}`} data-done={d.isPracticed}>
				<span class="dot" class:done={d.isPracticed}>
					{#if d.isPracticed}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5.500 12.500 4.200 4.200L18.500 8" /></svg>{/if}
				</span>
				<span class="letter" aria-hidden="true">{label(d.index, narrow)}</span>
				<span class="vh">{label(d.index, long)}{d.isPracticed ? `: ${t('Done for today')}` : ''}</span>
			</span>
		{/each}
	</span>
</a>

<style>
	.week {
		--done: #168469;
		--pending: #cfd1d9;
		--label: #686b75;
		display: grid;
		gap: var(--space-4);
		padding: var(--space-4) var(--space-1);
		color: var(--c-text);
		text-decoration: none;
		border-radius: var(--radius-lg);
		transition:
			background var(--duration-fast) var(--ease-out),
			box-shadow var(--duration-base) var(--ease-out),
			transform var(--duration-base) var(--ease-out);
	}
	/* Two equal cards side by side on wide screens; on a phone the week sits on the page without a card. */
	@media (min-width: 52rem) {
		.week {
			align-content: space-between;
			padding: var(--space-4);
			background: var(--c-surface);
			border: 1px solid var(--c-border);
			box-shadow: var(--c-shadow);
		}
		.week:hover {
			transform: translateY(-2px);
			box-shadow: var(--c-shadow-hover);
		}
	}
	.week:hover {
		background: var(--c-accent-soft);
	}
	.week:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	@media (prefers-color-scheme: dark) {
		:global(:root:not([data-theme='light'])) .week {
			--done: #68ddbb;
			--pending: #41434f;
			--label: #adb0c4;
		}
	}
	:global(:root[data-theme='dark']) .week {
		--done: #68ddbb;
		--pending: #41434f;
		--label: #adb0c4;
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.title {
		flex: 1;
		font-size: 1.25rem;
		font-weight: 700;
		letter-spacing: -0.02em;
	}
	.flame {
		inline-size: 1.25rem;
		fill: none;
		stroke: var(--label);
		stroke-width: 2;
		stroke-linejoin: round;
	}
	.count {
		color: var(--label);
		font-size: 0.875rem;
		font-weight: 600;
	}
	.days {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		max-inline-size: 28rem;
		inline-size: 100%;
		margin-inline: auto;
	}
	.day {
		display: grid;
		justify-items: center;
		gap: var(--space-2);
	}
	.dot {
		display: grid;
		place-items: center;
		inline-size: 2rem;
		block-size: 2rem;
		border: 1.5px solid var(--pending);
		border-radius: 50%;
		transition:
			border-color var(--duration-base) var(--ease-out),
			background var(--duration-base) var(--ease-out);
	}
	.dot.done {
		border-color: var(--done);
		animation: pop var(--duration-base) var(--ease-out);
	}
	.today .dot:not(.done) {
		border-color: var(--c-accent);
		box-shadow: 0 0 0 3px var(--c-accent-soft);
	}
	.dot svg {
		inline-size: 1.25rem;
		fill: none;
		stroke: var(--done);
		stroke-width: 2.6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.letter {
		color: var(--label);
		font-size: 0.75rem;
		font-weight: 600;
	}
	.today .letter {
		color: var(--c-text);
		font-weight: 800;
	}
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	@keyframes pop {
		from {
			transform: scale(0.8);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.week,
		.dot {
			transition: none;
			animation: none;
		}
		.week:hover {
			transform: none;
		}
	}
</style>
