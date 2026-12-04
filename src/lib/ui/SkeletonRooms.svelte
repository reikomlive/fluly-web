<script lang="ts">
	// Placeholder room and tutor cards while /speak loads (RoomCardShimmer, TutorCardShimmer): the same shimmer as SkeletonCards, stopped for
	// people who ask for less motion. `kinds` is the order of the cards: all = room, tutor, room, tutor; Tutors and Rooms four of one kind.
	import { i18n } from '$lib/state/i18n.svelte';

	let { kinds, testid = 'skeleton' }: { kinds: ReadonlyArray<'room' | 'tutor'>; testid?: string } = $props();
</script>

<div class="sk-list" role="status" aria-busy="true" data-testid={testid}>
	<span class="vh">{i18n.t('Loading...')}</span>
	{#each kinds as kind, i (i)}
		<div class="sk-card" aria-hidden="true" style:--d={`${i * 110}ms`}>
			{#if kind === 'room'}
				<div class="sk-between">
					<div class="sk-inline"><div class="sk sk-square"></div><div class="sk sk-name"></div></div>
					<div class="sk-inline"><div class="sk sk-pill"></div><div class="sk sk-dot"></div></div>
				</div>
				<div class="sk sk-title"></div>
				<div class="sk-members">{#each { length: 5 } as _, m (m)}<div class="sk-member"><div class="sk sk-avatar"></div><div class="sk sk-tag"></div></div>{/each}</div>
				<div class="sk sk-button"></div>
			{:else}
				<div class="sk-head">
					<div class="sk sk-photo"></div>
					<div class="sk-who"><div class="sk sk-name"></div><div class="sk sk-line short"></div><div class="sk sk-line shorter"></div></div>
					<div class="sk sk-dot"></div>
				</div>
				<div class="sk sk-line"></div>
				<div class="sk sk-line medium"></div>
				<div class="sk-inline"><div class="sk sk-chip"></div><div class="sk sk-chip"></div><div class="sk sk-chip"></div></div>
			{/if}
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
	.sk-between,
	.sk-head,
	.sk-inline,
	.sk-members {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.sk-between,
	.sk-members {
		justify-content: space-between;
	}
	.sk-head {
		gap: var(--space-3);
	}
	.sk-who {
		display: grid;
		gap: 0.5rem;
		flex: 1;
	}
	.sk-member {
		display: grid;
		justify-items: center;
		gap: 0.4rem;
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
	.sk-square {
		inline-size: 1.5rem;
		block-size: 1.5rem;
	}
	.sk-name {
		inline-size: 8rem;
		block-size: 1rem;
	}
	.sk-pill {
		inline-size: 3.25rem;
		block-size: 1.6rem;
		border-radius: 0.6rem;
	}
	.sk-dot {
		inline-size: 1.25rem;
		block-size: 1.25rem;
		border-radius: 50%;
	}
	.sk-title {
		inline-size: min(12.5rem, 70%);
		block-size: 1.25rem;
	}
	.sk-avatar {
		inline-size: 2.75rem;
		block-size: 2.75rem;
		border-radius: 50%;
	}
	.sk-tag {
		inline-size: 2.25rem;
		block-size: 0.6rem;
	}
	.sk-button {
		block-size: 3rem;
		border-radius: 0.75rem;
	}
	.sk-photo {
		inline-size: 4rem;
		block-size: 4rem;
		border-radius: 50%;
		flex: none;
	}
	.sk-line {
		block-size: 0.8rem;
	}
	.sk-line.short {
		inline-size: 5.5rem;
	}
	.sk-line.shorter {
		inline-size: 3.75rem;
	}
	.sk-line.medium {
		inline-size: min(13.75rem, 70%);
	}
	.sk-chip {
		inline-size: 4.5rem;
		block-size: 1.5rem;
		border-radius: 0.75rem;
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
