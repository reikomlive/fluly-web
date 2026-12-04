<script lang="ts">
	// A row of lesson cards that scrolls sideways and asks for more when its end comes within 500px (the app's horizontal
	// ListView with a scroll listener). An end that is still in view after a load asks again, so a short page keeps loading.
	import type { LessonCard } from '$lib/domain/card';
	import LessonCardTile from './LessonCardTile.svelte';

	let { items, pool, hasMore, busy, onmore, testid, label }: { items: LessonCard[]; pool?: readonly LessonCard[]; hasMore: boolean; busy: boolean; onmore: () => void; testid?: string; label: string } = $props();
	let row = $state<HTMLElement | null>(null);
	let end = $state<HTMLElement | null>(null);
	let io: IntersectionObserver | null = null;

	$effect(() => {
		const root = row;
		const el = end;
		if (!root || !el) return;
		io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && onmore(), { root, rootMargin: '0px 500px' });
		io.observe(el);
		return () => (io?.disconnect(), (io = null));
	});
	// Observing again makes the observer report the end's current state: still in view means one more page.
	$effect(() => {
		void items.length;
		if (!busy && end && io) {
			io.unobserve(end);
			io.observe(end);
		}
	});
</script>

<div class="row" bind:this={row} role="group" aria-label={label} aria-busy={busy} data-testid={testid}>
	{#each items as c (c.id)}<div class="cell"><LessonCardTile card={c} {pool} /></div>{/each}
	{#if busy}<div class="cell ph" aria-hidden="true"></div><div class="cell ph" aria-hidden="true"></div>{/if}
	{#if hasMore}<div class="end" bind:this={end} aria-hidden="true"></div>{/if}
</div>

<style>
	/* One row that scrolls sideways, snapping card by card. */
	.row {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: min(17rem, 78%);
		gap: var(--space-4);
		margin-block-start: var(--space-3);
		padding-block-end: var(--space-2);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-snap-type: x mandatory;
		scrollbar-width: thin;
	}
	.cell {
		scroll-snap-align: start;
		min-inline-size: 0;
	}
	.ph {
		min-block-size: 11rem;
		background: var(--c-surface-subtle);
		border-radius: var(--radius-lg);
		animation: pulse 1.2s ease-in-out infinite;
	}
	.end {
		inline-size: 1px;
	}
	@keyframes pulse {
		50% {
			opacity: 0.55;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.ph {
			animation: none;
		}
	}
</style>
