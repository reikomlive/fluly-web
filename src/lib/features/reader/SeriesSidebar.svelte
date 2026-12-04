<script lang="ts">
	// The desktop media workspace's right column (reader_screen_web.dart series sidebar): the episodes of the lesson's series, the current one
	// highlighted, numbered "N. title". Shown only for video lessons that belong to a series, on wide screens. Loaded on demand.
	import { onMount } from 'svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import { loadPool } from '$lib/features/home/catalog-client';
	import { episodesOf } from '$lib/domain/series';
	import type { LessonCard } from '$lib/domain/card';

	let { lessonId, lang, onready }: { lessonId: string; lang: string; onready: (shown: boolean) => void } = $props();
	const t = i18n.t;
	let episodes = $state<LessonCard[]>([]);
	let heading = $state('');

	onMount(async () => {
		const pool = await loadPool(lang);
		const card = pool.find((c) => c.id === lessonId);
		const sid = card?.seriesId ?? '';
		if (!card || sid === '' || sid.startsWith('ai_generated_')) return;
		const list = episodesOf(card, pool);
		if (list.length < 2) return;
		episodes = list;
		heading = card.seriesTitle || t('Series Playlist');
		onready(true);
	});
</script>

{#if episodes.length > 0}
	<aside class="side" aria-labelledby="series-h" data-testid="series-sidebar">
		<header>
			<h2 id="series-h">{heading}</h2>
			<span>{t('{count} Videos', { count: episodes.length })}</span>
		</header>
		<ol>
			{#each episodes as ep, i (ep.id)}
				<li>
					<a href={`/lesson/${ep.id}`} aria-current={ep.id === lessonId ? 'page' : undefined} data-testid="series-episode">{i + 1}. {ep.title}</a>
				</li>
			{/each}
		</ol>
	</aside>
{/if}

<style>
	.side {
		position: fixed;
		inset-block: 0;
		inset-inline-end: 0;
		z-index: 3;
		inline-size: clamp(260px, 29vw, 350px);
		display: flex;
		flex-direction: column;
		background: var(--c-surface);
		border-inline-start: 1px solid var(--c-border);
	}
	header {
		padding: var(--space-4);
		border-block-end: 1px solid var(--c-border);
	}
	h2 {
		margin: 0;
		font-size: 1rem;
	}
	header span {
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	ol {
		flex: 1;
		margin: 0;
		padding: 0 0 calc(var(--lesson-bar-h, 4.5rem) + 1rem);
		overflow-y: auto;
		list-style: none;
	}
	a {
		display: block;
		padding: var(--space-3) var(--space-4);
		color: inherit;
		font-size: 0.875rem;
		text-decoration: none;
		border-inline-start: 3px solid transparent;
	}
	a:hover {
		background: var(--c-surface-subtle);
	}
	a[aria-current='page'] {
		font-weight: 700;
		background: color-mix(in srgb, var(--c-accent) 12%, transparent);
		border-inline-start-color: var(--c-accent);
	}
	a:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: -2px;
	}
</style>
