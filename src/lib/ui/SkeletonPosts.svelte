<script lang="ts">
	// Placeholder post cards while a feed loads: an avatar, a name, a few lines of text and the action row, shimmering like SkeletonCards.
	import { i18n } from '$lib/state/i18n.svelte';

	let { count = 3, media = false, testid = 'skeleton' }: { count?: number; media?: boolean; testid?: string } = $props();
	const widths = ['92%', '78%', '64%', '86%'];
</script>

<div class="sk-list" role="status" aria-busy="true" data-testid={testid}>
	<span class="vh">{i18n.t('Loading...')}</span>
	{#each { length: count } as _, i (i)}
		<div class="sk-card" aria-hidden="true" style:--d={`${i * 110}ms`}>
			{#if media}
				<div class="sk sk-media"></div>
			{:else}
				<div class="sk-head">
					<div class="sk sk-avatar"></div>
					<div class="sk-who"><div class="sk sk-name"></div><div class="sk sk-time"></div></div>
				</div>
			{/if}
			<div class="sk-text">
				<div class="sk sk-line" style:inline-size={widths[i % 4]}></div>
				<div class="sk sk-line" style:inline-size={widths[(i + 2) % 4]}></div>
				{#if i % 2 === 0}<div class="sk sk-line" style:inline-size="40%"></div>{/if}
			</div>
			<div class="sk-actions"><div class="sk sk-pill"></div><div class="sk sk-pill"></div><div class="sk sk-pill wide"></div></div>
		</div>
	{/each}
</div>

<style>
	.sk-list {
		display: grid;
		gap: var(--space-3);
	}
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.sk-card {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
		animation: sk-in 240ms ease-out both;
		animation-delay: var(--d);
	}
	.sk-head {
		display: flex;
		gap: var(--space-3);
		align-items: center;
	}
	.sk-who,
	.sk-text {
		display: grid;
		gap: 0.5rem;
	}
	.sk-who {
		flex: 1;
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
	.sk-avatar {
		inline-size: 2.5rem;
		block-size: 2.5rem;
		border-radius: 50%;
	}
	.sk-media {
		block-size: 7rem;
		border-radius: var(--radius);
	}
	.sk-name {
		inline-size: 8rem;
		block-size: 0.85rem;
	}
	.sk-time {
		inline-size: 3.5rem;
		block-size: 0.7rem;
	}
	.sk-line {
		block-size: 0.85rem;
	}
	.sk-actions {
		display: flex;
		gap: var(--space-2);
	}
	.sk-pill {
		inline-size: 4.5rem;
		block-size: 2rem;
		border-radius: 999px;
	}
	.sk-pill.wide {
		inline-size: 6.5rem;
		margin-inline-start: auto;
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
