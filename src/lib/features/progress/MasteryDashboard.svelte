<script lang="ts">
	// MasteryDashboard: what the learner can do, from answers and performance (not XP). Score and confidence are separate: a high score with little
	// evidence is not treated as mastery. Live from users/{uid}/masteryEvidence; the vocabulary abilities also use the learner's words.
	import { ABILITIES, ABILITY_LABEL, buildMasteryProfile, evidenceFromDocs } from '$lib/domain/mastery-engine';
	import type { VocabularyItem } from '$lib/domain/vocabulary';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import type { Evidence } from '$lib/domain/mastery';

	let { uid, language, vocabulary }: { uid: string; language: string; vocabulary: VocabularyItem[] } = $props();
	const t = i18n.t;
	let evidence = $state.raw<Evidence[]>([]);
	const SHORT: Record<string, string> = { listeningComprehension: 'Listening', readingComprehension: 'Reading', recognitionVocabulary: 'Recognition', recallVocabulary: 'Recall', pronunciation: 'Pronunciation', spokenProduction: 'Speaking', grammarPatterns: 'Grammar', communicativeTasks: 'Can-do tasks' };
	const profile = $derived(buildMasteryProfile({ language, evidence, vocabulary: vocabulary.map((v) => ({ language: v.language, status: v.status, lastReviewed: v.lastReviewed ?? new Date(0) })) }));

	$effect(() => {
		let stop = () => {};
		let off = false;
		void getBackend().then((b) => {
			if (off) return;
			stop = b.watchMasteryEvidence(uid, language, (docs) => (evidence = evidenceFromDocs(docs)));
		});
		return () => {
			off = true;
			stop();
		};
	});
	const confidenceLabel = (c: number) => (c < 0.25 ? t('little evidence') : c < 0.6 ? t('growing confidence') : t('strong evidence'));
	const cefr = (l: string) => (l === 'Building evidence' ? t('Building evidence') : l);
</script>

<section class="mastery" aria-labelledby="ms-h" data-testid="mastery">
	<h2 id="ms-h">{t('What you can do')}</h2>
	<p class="muted">{t('Based on answers and performance, not XP.')}</p>
	<div class="can" data-testid="ms-cando">
		{#if profile.achieved.length === 0}
			<b>{t('Building your first verified can-do')}</b>
			<p>{t('Complete comprehension checks, reviews, pronunciation practice, and communicative tasks to add evidence.')}</p>
		{:else}
			<ul class="plain">{#each profile.achieved.slice(0, 4) as c (c.taskId)}<li data-testid="ms-achieved"><span aria-hidden="true">✓</span> {t(c.statement)} <b>{c.cefrLevel}</b></li>{/each}</ul>
		{/if}
		{#if profile.next.length}
			<hr />
			<b>{t('Closest next evidence')}</b>
			{#each profile.next.slice(0, 2) as c (c.taskId)}
				<p>{t(c.statement)}</p>
				<progress max="1" value={c.progress} aria-label={t(c.statement)} data-testid="ms-next"></progress>
			{/each}
		{/if}
	</div>
	<h3>{t('Ability profile')}</h3>
	<p class="muted">{t('Score and confidence are separate. A high score with little evidence is not treated as mastery.')}</p>
	<ul class="grid" data-testid="ms-abilities">
		{#each ABILITIES as ab (ab)}
			{@const a = profile.abilities[ab]}
			<li class="ability" data-testid="ms-ability">
				<b class="lvl">{cefr(a.cefrLevel)}</b>
				<span>{t(SHORT[ab])}</span>
				<progress max="1" value={a.score} aria-label={t(ABILITY_LABEL[ab])}></progress>
				<small>{Math.round(a.score * 100)}% · {confidenceLabel(a.confidence)}</small>
			</li>
		{/each}
	</ul>
	{#if profile.recentEvidence.length}
		<h3>{t('Recent evidence')}</h3>
		<ul class="plain">
			{#each profile.recentEvidence.slice(0, 5) as e (e.id)}<li class="ev" data-testid="ms-evidence"><span>{e.description}<small class="muted"> · {t(ABILITY_LABEL[e.ability])}</small></span><b>{Math.round(e.score * 100)}%</b></li>{/each}
		</ul>
	{/if}
</section>

<style>
	.mastery {
		display: grid;
		gap: var(--space-2);
	}
	h2,
	h3,
	p {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
	}
	.can {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
	}
	.plain {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr));
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.ability {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
		transition: transform var(--duration-fast) var(--ease-out), border-color var(--duration-fast) var(--ease-out);
	}
	.ability:hover {
		transform: translateY(-2px);
		border-color: var(--c-border-strong);
	}
	.lvl {
		text-align: end;
		color: var(--c-gold);
	}
	.ev {
		display: flex;
		justify-content: space-between;
		gap: var(--space-2);
	}
	progress {
		inline-size: 100%;
		accent-color: var(--c-accent);
	}
</style>
