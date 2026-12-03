<script lang="ts">
	// Placeholder lesson cards while a list loads (YouTube style). CSS only: each block's shimmer is a transformed highlight,
	// which the compositor moves without repainting, and it stops for people who ask for less motion.
	import { i18n } from '$lib/state/i18n.svelte';

	let { count = 6, rows = false, testid = 'skeleton' }: { count?: number; rows?: boolean; testid?: string } = $props();
</script>

<div class="sk-grid" class:rows role="status" aria-busy="true" data-testid={testid}>
	<span class="vh">{i18n.t('Loading...')}</span>
	{#each { length: count } as _, i (i)}
		<div class="sk-card" aria-hidden="true" style:--d={`${(i % 4) * 90}ms`}>
			<div class="sk sk-thumb"></div>
			<div class="sk-body">
				<div class="sk sk-line"></div>
				<div class="sk sk-line short"></div>
				<div class="sk-meta"><div class="sk sk-pill"></div><div class="sk sk-dot"></div></div>
			</div>
		</div>
	{/each}
</div>

<style>
	.sk-grid {
		display: grid;
		gap: var(--space-4);
		grid-template-columns: repeat(auto-fill, minmax(15.5rem, 1fr));
		margin-block-start: var(--space-3);
	}
	.sk-grid.rows {
		grid-template-columns: 1fr;
	}
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.sk-card {
		overflow: hidden;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
		animation: sk-in 240ms ease-out both;
		animation-delay: var(--d);
	}
	.sk-body {
		display: grid;
		gap: 0.6rem;
		padding: var(--space-3) var(--space-4) var(--space-4);
	}
	.sk {
		position: relative;
		overflow: hidden;
		background: var(--c-surface-subtle);
		border-radius: 0.4rem;
	}
	.sk::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--c-surface) 70%, transparent), transparent);
		transform: translateX(-100%);
		animation: sk-shine 1.4s ease-in-out infinite;
		animation-delay: var(--d);
		will-change: transform;
	}
	.sk-thumb {
		aspect-ratio: 16 / 9;
		border-radius: 0;
	}
	.sk-line {
		block-size: 0.9rem;
	}
	.sk-line.short {
		inline-size: 62%;
	}
	.sk-meta {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		margin-block-start: 0.15rem;
	}
	.sk-pill {
		inline-size: 4.5rem;
		block-size: 1.4rem;
		border-radius: 999px;
	}
	.sk-dot {
		inline-size: 3rem;
		block-size: 0.8rem;
	}
	@keyframes sk-shine {
		to {
			transform: translateX(100%);
		}
	}
	@keyframes sk-in {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sk::after,
		.sk-card {
			animation: none;
		}
	}
	:global(:root[data-reduce-motion='true']) .sk::after {
		animation: none;
	}
</style>
