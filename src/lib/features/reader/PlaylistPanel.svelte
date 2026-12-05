<script lang="ts">
	// The playlist of a lesson, as on YouTube: its title, how many lessons, "3 / 12", an "Up next" link and one row per lesson with the current
	// one highlighted and scrolled into view. Two variants of the same list: `side` is a fixed column at the inline end on wide screens (the reader
	// stays centered, see styles/reader.css); `sheet` is a dialog (a bottom sheet on phones) opened from the reader's Playlist button below 1100px,
	// closed again when a row is chosen. Loaded only when the lesson has a playlist or belongs to a series.
	import { cardImage } from '$lib/domain/card';
	import { playlistCountWord } from '$lib/domain/series';
	import { i18n } from '$lib/state/i18n.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import type { ListContext } from './list-context';

	let {
		ctx,
		lessonId,
		variant = 'side',
		collapsed = false,
		ontoggle,
		onclose,
		onchoose
	}: { ctx: ListContext; lessonId: string; variant?: 'side' | 'sheet'; collapsed?: boolean; ontoggle?: () => void; onclose?: () => void; onchoose?: () => void } = $props();
	const t = i18n.t;
	let list = $state<HTMLOListElement>();
	let modal = $state<Modal>();
	const index = $derived(ctx.items.findIndex((c) => c.id === lessonId));
	const next = $derived(index >= 0 ? (ctx.items[index + 1] ?? null) : null);
	const heading = $derived(ctx.titleIsKey ? t(ctx.title) : ctx.title);
	const countText = $derived(playlistCountWord(ctx.kind, ctx.items) === 'videos' ? t('{count} Videos', { count: ctx.items.length }) : `${ctx.items.length} ${t('Lessons')}`);

	// The list scrolls inside itself (not the page) so that the current item is in view, in the middle when it can be. A dialog is laid out
	// only once it is open, so the sheet measures a frame later.
	function center(): void {
		const row = list?.querySelector<HTMLElement>('[aria-current="page"]');
		if (!list || !row) return;
		list.scrollTop = Math.max(0, row.offsetTop - (list.clientHeight - row.offsetHeight) / 2);
	}
	$effect(() => {
		void index;
		void list;
		void collapsed;
		if (variant === 'sheet' || !collapsed) requestAnimationFrame(center);
	});
	// A row opens its lesson by client navigation (the link does that); the sheet closes with it and hands focus back to its button.
	function chosen(): void {
		if (variant !== 'sheet') return;
		onchoose?.();
		modal?.close();
	}
</script>

{#snippet meta(withNext = true)}
	<p class="meta">
		<span data-testid="playlist-count">{countText}</span>
		{#if index >= 0}<span data-testid="playlist-position">{t('{current} / {total}', { current: index + 1, total: ctx.items.length })}</span>{/if}
	</p>
	{#if next && withNext}
		<a class="next" href={ctx.hrefOf(next.id)} onclick={chosen} data-testid="playlist-next"><span class="label">{t('Up next')}</span><span class="name">{next.title}</span></a>
	{/if}
{/snippet}

{#snippet rows()}
	<ol bind:this={list}>
		{#each ctx.items as c, i (c.id)}
			{@const image = cardImage(c)}
			<li>
				<a href={ctx.hrefOf(c.id)} onclick={chosen} aria-current={c.id === lessonId ? 'page' : undefined} data-testid="series-episode">
					<span class="num" aria-hidden="true">{i + 1}</span>
					<span class="pic" aria-hidden="true">{#if image}<img src={image} alt="" loading="lazy" decoding="async" width="80" height="45" />{/if}</span>
					<span class="name">{c.title}</span>
				</a>
			</li>
		{/each}
	</ol>
{/snippet}

{#if variant === 'sheet'}
	<Modal bind:this={modal} title={heading} {onclose} sheet dismissible wide testid="playlist-sheet">
		<div class="sheet" id="playlist-sheet" data-testid="playlist-panel">
			<div class="head">{@render meta()}</div>
			{@render rows()}
		</div>
	</Modal>
{:else}
	<aside class="side" id="playlist-side" aria-labelledby="playlist-h" data-testid="playlist-panel">
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
		<header class:collapsible={collapsed} onclick={(e) => collapsed && !(e.target as HTMLElement).closest('button') && ontoggle?.()}>
			<div class="top">
				<div class="titles">
					<h2 id="playlist-h" data-testid="playlist-title">{heading}</h2>
					{@render meta(false)}
					{#if collapsed && next}<p class="nextline" data-testid="playlist-next-line">{t('Next: {title}', { title: next.title })}</p>{/if}
				</div>
				<button type="button" class="chev" onclick={ontoggle} aria-label={collapsed ? t('Expand playlist') : t('Collapse playlist')} aria-controls="playlist-body" data-testid="playlist-collapse">
					<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" class:up={!collapsed}><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
				</button>
			</div>
		</header>
		<div class="body" id="playlist-body" hidden={collapsed}>
			{#if next}
				<a class="next" href={ctx.hrefOf(next.id)} onclick={chosen} data-testid="playlist-next"><span class="label">{t('Up next')}</span><span class="name">{next.title}</span></a>
			{/if}
			{@render rows()}
		</div>
	</aside>
{/if}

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
	/* Collapsed: only the header card, at the top, as tall as its content. */
	.side:has(.body[hidden]) {
		inset-block-end: auto;
		border-block-end: 1px solid var(--c-border);
	}
	header {
		padding: var(--space-4);
		border-block-end: 1px solid var(--c-border);
	}
	.side:has(.body[hidden]) header {
		border-block-end: 0;
	}
	header.collapsible {
		cursor: pointer;
	}
	header.collapsible:hover {
		background: var(--c-surface-subtle);
	}
	.top {
		display: flex;
		gap: var(--space-2);
		align-items: flex-start;
		justify-content: space-between;
	}
	.titles {
		flex: 1;
		min-inline-size: 0;
	}
	.nextline {
		margin: var(--space-1, 0.25rem) 0 0;
		color: var(--c-muted);
		font-size: 0.8125rem;
		overflow-wrap: anywhere;
	}
	.chev {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.25rem;
		block-size: 2.25rem;
		margin: -0.375rem;
		color: inherit;
		background: transparent;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	.chev:hover {
		background: var(--c-surface-subtle);
	}
	.chev:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 0;
	}
	.chev svg.up {
		transform: rotate(180deg);
	}
	.body {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-block-size: 0;
	}
	.body[hidden] {
		display: none;
	}
	.body > .next {
		margin: var(--space-3) var(--space-4) var(--space-2);
	}
	@media (prefers-reduced-motion: no-preference) {
		.chev svg {
			transition: transform 0.15s ease;
		}
		.body:not([hidden]) {
			animation: playlist-open 0.15s ease-out;
		}
	}
	@keyframes playlist-open {
		from {
			opacity: 0;
		}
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
	/* The sheet: the same rows in a dialog, the list scrolling inside it. */
	.sheet {
		display: flex;
		flex-direction: column;
		min-block-size: 0;
	}
	.head {
		padding-block-end: var(--space-3);
		border-block-end: 1px solid var(--c-border);
	}
	.sheet ol {
		flex: none;
		max-block-size: min(26rem, 55dvh);
		padding: 0;
	}
</style>
