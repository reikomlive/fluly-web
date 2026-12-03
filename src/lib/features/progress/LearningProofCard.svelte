<script lang="ts">
	// LearningProofCard: the first assessment against the latest one on the same bank, the weakest skill, and the baseline or retake assessment.
	import { daysBetween, displayedLevel, proofFromAttempts, retakeDue, weakestSkill, type LearningProof } from '$lib/domain/learning-proof';
	import { PlacementEngine, isMeasurementApproved, parsePlacementItem, type PlacementDomain } from '$lib/domain/placement';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';

	let { uid, language, level }: { uid: string; language: string; level: string } = $props();
	const t = i18n.t;
	const NAME: Record<PlacementDomain, string> = { vocabulary: 'Vocabulary', grammar: 'Grammar', reading: 'Reading', listening: 'Listening' };
	let proof = $state.raw<LearningProof | null>(null);
	let loading = $state(true);
	let bank = $state<'unknown' | 'ready' | 'unavailable' | 'failed'>('unknown');
	let nonce = $state(0);

	$effect(() => {
		void nonce;
		const u = uid;
		const code = language;
		loading = true;
		bank = 'unknown';
		void (async () => {
			const b = await getBackend();
			const attempts = await b.getPlacementAttempts(u, code).catch(() => []);
			proof = proofFromAttempts(attempts);
			if (proof === null || retakeDue(proof, new Date())) {
				try {
					const docs = await Promise.race([b.loadPlacementBank(code), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))]);
					const items = docs.map((d) => parsePlacementItem(d.id, code, d.data)).filter(isMeasurementApproved);
					bank = new PlacementEngine({ items, language: code, initialLevel: level }).hasMinimumCoverage ? 'ready' : 'unavailable';
				} catch {
					bank = 'failed';
				}
			}
			loading = false;
		})();
	});
	const weakest = $derived(proof ? weakestSkill(proof) : null);
	const compared = $derived(!!proof && proof.attempts > 1 && proof.mostRecentLevel === null);
	const practiceHref = (s: PlacementDomain) => (s === 'vocabulary' ? '/vocabulary' : '/home/browse');
</script>

<section class="proof" aria-labelledby="lp-h" data-testid="proof">
	<h2 id="lp-h">{t('Your measured progress')}</h2>
	{#if proof}
		<p data-testid="lp-level">{compared ? t('Assessed level: {before} → {after} over {days} days.', { before: proof.baselineLevel, after: proof.latestLevel, days: daysBetween(proof) }) : displayedLevel(proof)}</p>
		{#if proof.isProvisional}<p>{t('Provisional estimate')}</p>{/if}
		<ul class="skills">
			{#each Object.entries(proof.latestSkills) as [d, s] (d)}
				<li data-testid="lp-skill">{t(NAME[d as PlacementDomain])} · {compared && proof.baselineSkills[d as PlacementDomain] ? `${proof.baselineSkills[d as PlacementDomain]!.level} → ${s!.level}` : s!.level}</li>
			{/each}
		</ul>
		{#if weakest}<a href={practiceHref(weakest)} data-testid="lp-practice">{t('Practice {skill}', { skill: t(NAME[weakest]) })}</a>{/if}
	{/if}
	{#if loading}
		<progress aria-label={t('Loading...')}></progress>
	{:else if bank === 'ready'}
		<Button variant="primary" onclick={() => (location.href = `/placement-test?lang=${encodeURIComponent(language)}&level=${encodeURIComponent(level)}`)} data-testid="lp-assess">{proof === null ? t('Take a baseline assessment') : t('Retake the assessment')}</Button>
	{:else if bank === 'failed'}
		<p>{t('Could not check assessment availability.')}</p>
		<Button variant="quiet" onclick={() => nonce++}>{t('Try again')}</Button>
	{:else if bank === 'unavailable'}
		<p data-testid="lp-unavailable">{t('An assessment is not available for this language yet.')}</p>
	{/if}
</section>

<style>
	.proof {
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
	.skills {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
</style>
