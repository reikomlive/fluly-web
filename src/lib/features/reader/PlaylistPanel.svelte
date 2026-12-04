<script lang="ts">
	// The playlist beside a lesson, as on YouTube: its title, how many lessons, "3 / 12", an "Up next" link and one row per lesson with the current
	// one highlighted and scrolled into view. On wide screens a fixed column at the inline end (the reader stays centered, see styles/reader.css);
	// on narrow screens it sits below the lesson. Loaded only when the lesson has a playlist or belongs to a series.
	import { cardImage } from '$lib/domain/card';
	import { i18n } from '$lib/state/i18n.svelte';
	import type { ListContext } from './list-context';

	let { ctx, lessonId }: { ctx: ListContext; lessonId: string } = $props();
	const t = i18n.t;
	let list: HTMLOListElement;
	const index = $derived(ctx.items.findIndex((c) => c.id === lessonId));
	const next = $derived(index >= 0 ? (ctx.items[index + 1] ?? null) : null);
	const heading = $derived(ctx.titleIsKey ? t(ctx.title) : ctx.title);
	const countText = $derived(ctx.kind === 'series' ? t('{count} Videos', { count: ctx.items.length }) : `${ctx.items.length} ${t('Lessons')}`);

	// The list scrolls inside itself (not the page) so that the current item is in view, in the middle when it can be.
	$effect(() => {
		void index;
		const row = list?.querySelector<HTMLElement>('[aria-current="page"]');
		if (!row) return;
		list.scrollTop = Math.max(0, row.offsetTop - (list.clientHeight - row.offsetHeight) / 2);
	});
</script>

<aside class="side" aria-labelledby="playlist-h" data-testid="playlist-panel">
	<header>
		<h2 id="playlist-h" data-testid="playlist-title">{heading}</h2>
		<p class="meta">
			<span data-testid="playlist-count">{countText}</span>
			{#if index >= 0}<span data-testid="playlist-position">{t('{current} / {total}', { current: index + 1, total: ctx.items.length })}</span>{/if}
		</p>
		{#if next}
			<a class="next" href={ctx.hrefOf(next.id)} data-testid="playlist-next"><span class="label">{t('Up next')}</span><span class="name">{next.title}</span></a>
		{/if}
	</header>
	<ol bind:this={list}>
		{#each ctx.items as c, i (c.id)}
			{@const image = cardImage(c)}
			<li>
				<a href={ctx.hrefOf(c.id)} aria-current={c.id === lessonId ? 'page' : undefined} data-testid="series-episode">
					<span class="num" aria-hidden="true">{i + 1}</span>
					<span class="pic" aria-hidden="true">{#if image}<img src={image} alt="" loading="lazy" decoding="async" width="80" height="45" />{/if}</span>
					<span class="name">{c.title}</span>
				</a>
			</li>
		{/each}
	</ol>
</aside>

<style>
	.side {
		position: fixed;
		inset-block: 0;
		inset-inline-end: 0;
		z-index: 3;
		display: flex;
		flex-direction: column;
		inline-size: var(--reader-list-w);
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
		overflow-wrap: anywhere;
	}
	.meta {
		display: flex;
		gap: var(--space-2);
		margin: 0;
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	.next {
		display: grid;
		gap: 0.125rem;
		margin-block-start: var(--space-3);
		padding: var(--space-2) var(--space-3);
		color: inherit;
		text-decoration: none;
		background: var(--c-surface-subtle);
		border-radius: var(--radius-md, 0.75rem);
	}
	.next:hover {
		background: var(--c-accent-soft);
	}
	.label {
		color: var(--c-muted);
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: uppercase;
	}
	.next .name {
		font-size: 0.875rem;
		overflow-wrap: anywhere;
	}
	ol {
		position: relative;
		flex: 1;
		margin: 0;
		padding: 0 0 calc(var(--lesson-bar-h, 4.5rem) + 1rem);
		overflow-y: auto;
		list-style: none;
	}
	li a {
		display: grid;
		grid-template-columns: 1.5rem 5rem 1fr;
		gap: var(--space-2);
		align-items: center;
		padding: var(--space-2) var(--space-3);
		color: inherit;
		font-size: 0.875rem;
		text-decoration: none;
		border-inline-start: 3px solid transparent;
	}
	li a:hover {
		background: var(--c-surface-subtle);
	}
	li a[aria-current='page'] {
		font-weight: 700;
		background: color-mix(in srgb, var(--c-accent) 12%, transparent);
		border-inline-start-color: var(--c-accent);
	}
	a:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: -2px;
	}
	.num {
		color: var(--c-muted);
		font-size: 0.75rem;
		text-align: center;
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
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}
	/* Narrow screens: the playlist follows the lesson, in the same column. */
	@media (max-width: 1099.98px) {
		.side {
			position: static;
			max-inline-size: var(--measure);
			margin: 0 auto calc(var(--lesson-bar-h, 4.5rem) + 1rem);
			border: 1px solid var(--c-border);
			border-radius: var(--radius-md, 0.75rem);
			inline-size: calc(100% - 2 * var(--space-4));
		}
		ol {
			flex: none;
			max-block-size: 26rem;
			padding-block-end: 0;
		}
	}
</style>
