<script lang="ts">
	import { cardImage, type LessonCard } from '$lib/domain/card';

	let { card }: { card: LessonCard } = $props();
	const kind = $derived(card.mediaKind === 'video' ? 'Video' : card.mediaKind === 'none' ? 'Reading' : 'Audio');
	const minutes = $derived(card.durationSeconds ? Math.max(1, Math.round(card.durationSeconds / 60)) : null);
</script>

<a class="tile" href={`/lesson/${encodeURIComponent(card.id)}`} data-testid="lesson-card">
	<span class="thumb">
		{#if cardImage(card)}<img src={cardImage(card)} alt="" loading="lazy" decoding="async" width="320" height="180" />{/if}
		<span class="badge-kind" aria-hidden="true">{kind}</span>
	</span>
	<span class="body">
		<span class="title">{card.title}</span>
		<span class="meta">
			<span class="pill">{card.difficulty}</span>
			{#if minutes}<span class="dur">{minutes} min</span>{/if}
		</span>
	</span>
</a>

<style>
	.tile {
		display: grid;
		grid-template-rows: auto 1fr;
		inline-size: 100%;
		color: var(--c-text);
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		box-shadow: var(--c-shadow);
		transition:
			transform var(--duration-base) var(--ease-out),
			box-shadow var(--duration-base) var(--ease-out),
			border-color var(--duration-fast) var(--ease-out);
	}
	.tile:hover {
		transform: translateY(-4px);
		border-color: var(--c-border-strong);
		box-shadow: var(--c-shadow-hover);
	}
	.tile:active {
		transform: translateY(-1px) scale(0.99);
	}
	.thumb {
		position: relative;
		display: block;
		aspect-ratio: 16 / 9;
		background: var(--c-surface-subtle);
		overflow: hidden;
	}
	img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		display: block;
		transition: transform var(--duration-base) var(--ease-out);
	}
	.tile:hover img {
		transform: scale(1.04);
	}
	.badge-kind {
		position: absolute;
		inset-block-end: var(--space-2);
		inset-inline-start: var(--space-2);
		padding: 0.2rem 0.55rem;
		font-size: 0.72rem;
		font-weight: 700;
		letter-spacing: 0.03em;
		color: #ffffff;
		background: rgba(18, 16, 48, 0.78);
		backdrop-filter: blur(6px);
		border: 1px solid rgba(255, 255, 255, 0.16);
		border-radius: 999px;
	}
	.body {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-4) var(--space-4);
		align-content: space-between;
	}
	.title {
		font-weight: 700;
		font-size: 0.975rem;
		line-height: 1.35;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
	}
	.meta {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--c-muted);
		font-size: 0.8125rem;
		text-transform: capitalize;
	}
	.pill {
		padding: 0.125rem 0.5rem;
		font-weight: 600;
		color: var(--c-text);
		background: var(--c-accent-soft);
		border-radius: 999px;
	}
	.dur {
		font-weight: 500;
	}
</style>
