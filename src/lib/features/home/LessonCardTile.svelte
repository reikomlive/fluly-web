<script lang="ts">
	import { cardImage, type LessonCard } from '$lib/domain/card';

	let { card }: { card: LessonCard } = $props();
	const kind = $derived(card.mediaKind === 'video' ? 'Video' : card.mediaKind === 'none' ? 'Reading' : 'Audio');
	const minutes = $derived(card.durationSeconds ? Math.max(1, Math.round(card.durationSeconds / 60)) : null);
</script>

<a class="tile" href={`/lesson/${encodeURIComponent(card.id)}`} data-testid="lesson-card">
	<span class="thumb">
		{#if cardImage(card)}<img src={cardImage(card)} alt="" loading="lazy" decoding="async" width="320" height="180" />{/if}
	</span>
	<span class="body">
		<span class="title">{card.title}</span>
		<span class="meta">{kind} &middot; {card.difficulty}{#if minutes} &middot; {minutes} min{/if}</span>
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
		border-radius: var(--radius);
		overflow: hidden;
	}
	.tile:hover {
		border-color: var(--c-muted);
	}
	.thumb {
		display: block;
		aspect-ratio: 16 / 9;
		background: var(--c-border);
	}
	img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		display: block;
	}
	.body {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3);
		align-content: start;
	}
	.title {
		font-weight: 600;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
	}
	.meta {
		color: var(--c-muted);
		font-size: 0.875rem;
		text-transform: capitalize;
	}
</style>
