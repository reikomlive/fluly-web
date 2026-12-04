<script lang="ts">
	// The episodes of a video series (showPlaylistBottomSheet): the series title, how many videos, and one row per episode with its
	// picture, "Part N: title" and a play mark, the episode that was opened highlighted. An episode opens its lesson.
	import { onMount } from 'svelte';
	import { cardImage, type LessonCard } from '$lib/domain/card';
	import { i18n } from '$lib/state/i18n.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { current, episodes, onclose }: { current: LessonCard; episodes: LessonCard[]; onclose: () => void } = $props();
	const t = i18n.t;
	let list: HTMLElement;
	// A long series opens at the episode that was chosen (the app scrolls to it from the fourth on).
	onMount(() => {
		if (episodes.findIndex((e) => e.id === current.id) > 3) list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' });
	});
</script>

<Modal title={current.seriesTitle || t('Playlist')} {onclose} testid="series-sheet" sheet dismissible>
	<p class="count" data-testid="series-count">{t('{count} videos', { count: episodes.length })}</p>
	<ul bind:this={list} class="episodes">
		{#each episodes as e, i (e.id)}
			{@const on = e.id === current.id}
			{@const image = cardImage(e)}
			<li>
				<a href={`/lesson/${encodeURIComponent(e.id)}`} class:on aria-current={on ? 'true' : undefined} data-testid="series-episode">
					<span class="pic">{#if image}<img src={image} alt="" loading="lazy" decoding="async" width="80" height="45" />{/if}</span>
					<span class="name">{t('Part {number}: {title}', { number: e.seriesIndex ?? i + 1, title: e.title })}</span>
					<Icon name="play" size={on ? 22 : 18} />
				</a>
			</li>
		{/each}
	</ul>
</Modal>

<style>
	.count {
		margin: 0 0 var(--space-3);
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.episodes {
		display: grid;
		gap: var(--space-1);
		max-block-size: 60dvh;
		margin: 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}
	a {
		display: grid;
		grid-template-columns: 5rem 1fr auto;
		gap: var(--space-3);
		align-items: center;
		padding: var(--space-2);
		color: var(--c-text);
		text-decoration: none;
		border-radius: var(--radius-md, 0.75rem);
	}
	a:hover {
		background: var(--c-accent-soft);
	}
	a:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: -2px;
	}
	a.on {
		background: var(--c-accent-soft);
		color: var(--c-accent);
		font-weight: 700;
	}
	.pic {
		display: block;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		background: var(--c-surface-subtle);
		border-radius: 0.5rem;
	}
	img {
		display: block;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
	.name {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
		font-size: 0.875rem;
	}
	a :global(svg) {
		color: var(--c-muted);
	}
	a.on :global(svg) {
		color: var(--c-accent);
	}
</style>
