<script lang="ts">
	// LessonVocabProgressBanner: above the first sentence. All words known: a gold note; every new word explored: a green note; otherwise a progress
	// bar (orange under 30%, amber under 70%, green after) with the colour legend of the four statuses.
	import { i18n } from '$lib/state/i18n.svelte';

	let { unknown, tapped, explored }: { unknown: number; tapped: number; explored: boolean } = $props();
	const t = i18n.t;
	const progress = $derived(unknown > 0 ? tapped / unknown : 0);
	const tone = $derived(progress < 0.3 ? 'low' : progress < 0.7 ? 'mid' : 'high');

	/** Puts the banner right before the lesson text (the article is server-rendered; this component loads later with the reader). */
	function beforeText(node: HTMLElement) {
		document.getElementById('lesson-text')?.before(node);
		return { destroy: () => node.remove() };
	}
</script>

<div class="banner" use:beforeText data-testid="vocab-banner">
	{#if unknown === 0}
		<div class="note gold" data-testid="vocab-banner-known">
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z" /></svg>
			<div><strong>{t('You already know all the words here!')}</strong><span>{t('Keep reading to reinforce your knowledge.')}</span></div>
		</div>
	{:else if explored}
		<div class="note green" data-testid="vocab-banner-explored">
			<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8 12.5 3 3 5-6" /></svg>
			<div><strong>{t("You've explored all the new words!")}</strong><span>{t('Great job: keep reading to master them.')}</span></div>
		</div>
	{:else}
		<div class="bar" role="progressbar" aria-label={t('Progress')} aria-valuemin="0" aria-valuemax={unknown} aria-valuenow={tapped} data-testid="vocab-banner-bar"><i class={tone} style:inline-size={`${Math.round(progress * 100)}%`}></i></div>
		<ul class="legend" data-testid="vocab-banner-legend">
			<li><b style:background="rgba(33, 150, 243, 0.8)"></b>1: {t('Unknown')}</li>
			<li><b style:background="var(--c-word-2)"></b>2: {t('Learning')}</li>
			<li><b style:background="var(--c-word-3)"></b>3: {t('Seen before')}</li>
			<li><b style:background="var(--c-word-4)"></b>4: {t('Mastered')}</li>
		</ul>
	{/if}
</div>

<style>
	.banner {
		margin-block: 0 var(--space-4);
	}
	.note {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: var(--space-3) var(--space-4);
		border: 1px solid;
		border-radius: 12px;
	}
	.note.gold {
		background: color-mix(in srgb, #ffc107 12%, transparent);
		border-color: color-mix(in srgb, #ffc107 40%, transparent);
	}
	.note.green {
		background: color-mix(in srgb, #4caf50 12%, transparent);
		border-color: color-mix(in srgb, #4caf50 40%, transparent);
	}
	.note svg {
		flex: none;
		inline-size: 1.75rem;
		block-size: 1.75rem;
		fill: none;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.gold svg {
		fill: #ffc107;
		stroke: #b58900;
	}
	.green svg {
		stroke: #2e7d32;
	}
	.note div {
		display: grid;
		gap: 0.125rem;
		font-family: var(--font-ui);
	}
	.note strong {
		font-size: 0.8125rem;
	}
	.note span {
		color: var(--c-muted);
		font-size: 0.75rem;
	}
	.bar {
		block-size: 0.375rem;
		margin-block-start: var(--space-2);
		overflow: hidden;
		background: var(--c-surface-subtle);
		border-radius: 4px;
	}
	.bar i {
		display: block;
		block-size: 100%;
		transition: inline-size 250ms ease-out;
	}
	.bar i.low {
		background: #f57c00;
	}
	.bar i.mid {
		background: #ffb300;
	}
	.bar i.high {
		background: #43a047;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.65rem;
		margin: var(--space-2) 0 0;
		padding: 0;
		color: var(--c-muted);
		font-family: var(--font-ui);
		font-size: 0.6875rem;
		list-style: none;
	}
	.legend li {
		display: inline-flex;
		gap: 0.25rem;
		align-items: center;
	}
	.legend b {
		inline-size: 0.625rem;
		block-size: 0.625rem;
		border-radius: 50%;
	}
	@media (prefers-reduced-motion: reduce) {
		.bar i {
			transition: none;
		}
	}
</style>
