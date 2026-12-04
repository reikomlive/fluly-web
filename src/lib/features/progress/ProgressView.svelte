<script lang="ts">
	// /progress: ProgressScreen: the vocabulary milestone, the streak, the learning proof card, the mastery dashboard and the weekly chart.
	// Shows the vocabulary milestone, the streak summary (StreakTracker.summary: syncs the queue, then reads users/{uid}/streakState/current),
	// activity totals, a breakdown and per-language word counts.
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { getLangCode } from '$lib/domain/language';
	import { levelDetails } from '$lib/domain/progress';
	import type { StreakSummary } from '$lib/domain/streak';
	import type { VocabularyItem } from '$lib/domain/vocabulary';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import LearningProofCard from './LearningProofCard.svelte';
	import MasteryDashboard from './MasteryDashboard.svelte';
	import StreakCard from './StreakCard.svelte';
	import SessionsWeek from './SessionsWeek.svelte';
	import WeeklyChart from './WeeklyChart.svelte';
	import type { DayData } from '$lib/domain/weekly-activity';
	import { loadVocabulary } from '../vocab/vocabulary-service';

	const t = i18n.t;
	let items = $state.raw<VocabularyItem[] | null>(null);
	let summary = $state.raw<StreakSummary | null>(null);
	// The weekly chart's activity-log read, shared with the "Sessions this week" block (read once).
	let week = $state.raw<DayData[] | null>(null);
	let signIn = $state(false);
	let loadedFor = '';

	const doc = $derived(session.profile?.doc ?? {});
	const language = $derived(session.profile?.currentLanguage ?? '');
	const code = $derived(getLangCode(language));
	const known = $derived((items ?? []).filter((v) => v.status > 0 && getLangCode(v.language) === code).length);
	const weekAgo = () => Date.now() - 7 * 24 * 3600 * 1000;
	const weekly = $derived((items ?? []).filter((v) => v.status > 0 && getLangCode(v.language) === code && v.learnedAt !== null && v.learnedAt.getTime() > weekAgo()).length);
	const level = $derived(levelDetails(known));
	const bar = $derived(Math.min(1, level.nextGoal > 0 ? known / level.nextGoal : 0));
	const languages = $derived([...new Set((items ?? []).filter((v) => v.status > 0).map((v) => v.language))]);
	const nameOf = (l: string) => AVAILABLE_LANGUAGES.find(([c, n]) => c === getLangCode(l) || n === l)?.[1] ?? l;
	const num = (k: string) => (typeof doc[k] === 'number' ? (doc[k] as number) : 0);

	async function refreshSummary() {
		const { currentStreakUser, getStreakTracker } = await import('$lib/features/streak');
		const user = currentStreakUser();
		if (user) summary = await getStreakTracker().summary(user);
	}

	$effect(() => {
		const uid = session.user?.uid;
		if (!uid || loadedFor === uid) return;
		loadedFor = uid;
		void (async () => {
			const backend = await getBackend();
			items = await loadVocabulary(backend, uid).catch(() => []);
			const { currentStreakUser, getStreakTracker } = await import('$lib/features/streak');
			const user = currentStreakUser();
			if (user) summary = await getStreakTracker().summary(user);
		})();
	});

</script>

<section class="pg" aria-labelledby="pg-h">
	<h1 id="pg-h">{t('Your Progress')}</h1>
	{#if session.status === 'guest'}
		<p class="muted" data-testid="pg-guest">{t('Please login to view progress')}</p>
		<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign in')}</Button>
	{:else if session.status !== 'signed-in' || items === null}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else}
		<div class="card" data-testid="pg-level">
			<SessionsWeek days={week} />
			<p class="label">{nameOf(language)}</p>
			<p class="big" data-testid="pg-known">{known}</p>
			<p>{t(level.fullLabel)}</p>
			<progress max="1" value={bar} aria-label={t('Progress to next vocabulary milestone')}></progress>
			<p class="muted">{t('{percent}% to the next vocabulary milestone ({goal})', { percent: (bar * 100).toFixed(1), goal: level.nextGoal })}</p>
		</div>

		{#if summary}
			<StreakCard {summary} onchange={refreshSummary} />
		{:else}
			<div class="card" data-testid="pg-streak"><h2>{t('Daily streak')}</h2><p class="muted">{t('Loading...')}</p></div>
		{/if}

		<LearningProofCard uid={session.user!.uid} language={code} level={session.profile?.languageLevels?.[code] ?? session.profile?.languageLevels?.[language.toLowerCase()] ?? 'A1'} />
		<MasteryDashboard uid={session.user!.uid} language={code} vocabulary={items} />
		<WeeklyChart uid={session.user!.uid} onloaded={(d) => (week = d)} />

		<h2>{t('Activity totals')}</h2>
		<dl class="grid">
			<div><dt>{t('Daily Streak')}</dt><dd data-testid="pg-days">{t('{count} days', { count: summary ? summary.current : num('streakDays') })}</dd></div>
			<div><dt>{t('Weekly Words')}</dt><dd data-testid="pg-weekly">+{weekly}</dd></div>
			<div><dt>{t('Listening')}</dt><dd>{num('totalListeningMinutes')} min</dd></div>
			<div><dt>{t('Total XP')}</dt><dd data-testid="pg-xp">{num('xp')}</dd></div>
		</dl>

		<h2>{t('Breakdown')}</h2>
		<dl class="rows">
			<div><dt>{t('Total Words Learned')}</dt><dd>{known}</dd></div>
			<div><dt>{t('Current Milestone')}</dt><dd>{t('Level {level}', { level: level.level })}</dd></div>
			<div><dt>{t('Next Goal')}</dt><dd>{t('{count} words', { count: level.nextGoal })}</dd></div>
		</dl>

		{#if languages.length > 0}
			<h2>{t('All Languages')}</h2>
			<ul class="langs" data-testid="pg-langs">
				{#each languages as l (l)}
					<li><span>{nameOf(l)}</span><b>{(items ?? []).filter((v) => v.status > 0 && v.language === l).length}</b></li>
				{/each}
			</ul>
		{/if}
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.pg {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 40rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2,
	p,
	dl {
		margin: 0;
	}
	.muted,
	.label {
		color: var(--c-muted);
	}
	.card {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.big {
		font-size: 2.25rem;
		font-weight: 800;
	}
	progress {
		inline-size: 100%;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: var(--space-2);
	}
	.grid div,
	.rows div {
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.rows {
		display: grid;
		gap: var(--space-2);
	}
	.rows div {
		flex-direction: row;
		justify-content: space-between;
	}
	dt {
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	dd {
		margin: 0;
		font-weight: 800;
		font-size: 1.125rem;
	}
	.langs {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.langs li {
		display: flex;
		justify-content: space-between;
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
</style>
