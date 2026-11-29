<script lang="ts">
	// The Reader's coach marks (ReaderScreenWrapper._showTutorial / _createTargets, tutorial_coach_mark): a dimmed page with a spotlight on
	// the first word, the sentence area and, when the reader has it, the reading view switch. Finishing or skipping marks the first-time
	// flow as seen (TutorialBloc CompleteTutorial -> TutorialRepository.markTutorialAsSeen).
	import { onMount } from 'svelte';
	import { coachSteps, markTutorialAsSeen } from '$lib/domain/tutorial';
	import { i18n } from '$lib/state/i18n.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import Button from '$lib/ui/Button.svelte';
	import { rangeFor, wordTokens } from './word-hit';

	let { textEl, lang, modeEl, ondone }: { textEl: HTMLElement; lang: string; modeEl: () => HTMLElement | null; ondone: () => void } = $props();
	const t = i18n.t;
	const steps = coachSteps(modeEl() !== null);
	let index = $state(0);
	let rect = $state<{ x: number; y: number; w: number; h: number } | null>(null);
	let card: HTMLElement | undefined = $state();
	const PAD = 5;

	/** Where the step's target is, in viewport pixels (null when it is not on the page). */
	function targetRect(id: string): DOMRect | null {
		if (id === 'mode') return modeEl()?.getBoundingClientRect() ?? null;
		const p = textEl.querySelector<HTMLElement>('p[data-i]');
		if (!p) return null;
		if (id === 'phrase') return p.getBoundingClientRect();
		const first = wordTokens(p.textContent ?? '', lang)[0];
		const r = first ? rangeFor(p, first.start, first.end) : null;
		return r?.getBoundingClientRect() ?? p.getBoundingClientRect();
	}
	function place() {
		const r = targetRect(steps[index].id);
		rect = r ? { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 } : null;
	}
	function show(i: number) {
		index = i;
		const el = steps[i].id === 'mode' ? modeEl() : textEl.querySelector<HTMLElement>('p[data-i]');
		el?.scrollIntoView({ block: 'center', behavior: 'auto' });
		place();
		queueMicrotask(() => card?.querySelector<HTMLElement>('[data-next]')?.focus());
	}
	function finish() {
		markTutorialAsSeen(browserPrefs());
		ondone();
	}
	const next = () => (index >= steps.length - 1 ? finish() : show(index + 1));

	onMount(() => {
		show(0);
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') finish();
		};
		document.addEventListener('keydown', onKey);
		addEventListener('resize', place);
		addEventListener('scroll', place, true);
		return () => {
			document.removeEventListener('keydown', onKey);
			removeEventListener('resize', place);
			removeEventListener('scroll', place, true);
		};
	});

	// The card goes below the target, or above it when there is no room (the mode switch sits at the bottom).
	const below = $derived(rect ? rect.y + rect.h + 240 < innerHeight : true);
	const cardStyle = $derived(
		rect
			? `inset-inline-start:${Math.max(8, Math.min(rect.x, innerWidth - 328))}px;${below ? `top:${rect.y + rect.h + 12}px` : `bottom:${innerHeight - rect.y + 12}px`}`
			: 'inset-inline-start:8px;top:30%'
	);
</script>

<div class="coach" data-testid="reader-tutorial">
	{#if rect}<div class="spot" style:left="{rect.x}px" style:top="{rect.y}px" style:width="{rect.w}px" style:height="{rect.h}px" data-testid="coach-spot"></div>{:else}<div class="dim"></div>{/if}
	<div class="card" role="dialog" aria-modal="true" aria-labelledby="coach-title" style={cardStyle} bind:this={card}>
		<div class="top">
			<span class="kicker" data-testid="coach-step">{t('READER GUIDE · {step} OF 3', { step: steps[index].id === 'mode' ? 3 : index + 1 })}</span>
			<button type="button" class="skip" onclick={finish} data-testid="coach-skip">{t('Skip')}</button>
		</div>
		<h2 id="coach-title">{t(steps[index].title)}</h2>
		<p>{t(steps[index].description)}</p>
		<div class="act"><Button onclick={next} data-next data-testid="coach-next">{index >= steps.length - 1 ? t('Done') : t('Next')}</Button></div>
	</div>
</div>

<style>
	.coach {
		position: fixed;
		inset: 0;
		z-index: 60;
	}
	.dim {
		position: absolute;
		inset: 0;
		background: rgb(0 0 0 / 0.85);
	}
	.spot {
		position: absolute;
		border-radius: 0.5rem;
		box-shadow: 0 0 0 100vmax rgb(0 0 0 / 0.85);
		pointer-events: none;
	}
	.card {
		position: absolute;
		inline-size: min(20rem, calc(100vw - 1rem));
		padding: var(--space-4);
		color: #fff;
		background: linear-gradient(135deg, #5c45e8, #2e7bea);
		border-radius: 1rem;
	}
	.top {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.kicker {
		font-size: 0.6875rem;
		font-weight: 700;
		letter-spacing: 0.04em;
		opacity: 0.8;
	}
	.skip {
		min-block-size: 2.75rem;
		padding-inline: var(--space-2);
		font: inherit;
		color: rgb(255 255 255 / 0.85);
		background: none;
		border: 0;
		cursor: pointer;
	}
	h2 {
		margin: var(--space-1) 0;
		font-size: 1.125rem;
	}
	p {
		margin: 0 0 var(--space-3);
	}
	.act {
		display: flex;
		justify-content: flex-end;
	}
	.act :global(.btn) {
		background: #fff;
		color: #5533ff;
		border-color: #fff;
	}
</style>
