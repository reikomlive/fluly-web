<script lang="ts">
	import { untrack } from 'svelte';
	import type { LessonView } from '$lib/domain/lesson-view';

	let { view, activeIndex = -1 }: { view: LessonView; activeIndex?: number } = $props();
	// Video and YouTube lessons need a frame; direct audio plays through an <audio> element with no frame.
	const framed = $derived(
		view.mediaKind === 'video' ||
			view.mediaKind === 'youtube-audio' ||
			(view.mediaKind === 'audio' && (/youtu/i.test(view.mediaUrl ?? '') || view.id.startsWith('yt_')))
	);
	// Long titles show two lines; the chevron appears only when the title is cut, and opens it in full.
	let titleEl: HTMLHeadingElement;
	let cut = $state(false);
	let full = $state(false);
	// A new lesson starts with the title closed.
	$effect.pre(() => {
		void view.title;
		full = false;
	});
	$effect(() => {
		const check = () => {
			if (!untrack(() => full)) cut = titleEl.scrollHeight > titleEl.clientHeight + 1;
		};
		check();
		const ro = new ResizeObserver(check);
		ro.observe(titleEl);
		return () => ro.disconnect();
	});
</script>

<article class="lesson" lang={view.lang} dir={view.dir} data-lesson-id={view.id}>
	<header class="head">
		{#if view.seriesTitle}<p class="eyebrow">{view.seriesTitle}</p>{/if}
		<div class="title-row">
			<h1 id="lesson-title" class:full bind:this={titleEl}>{view.title}</h1>
			{#if cut}
				<button type="button" class="more" aria-expanded={full} aria-controls="lesson-title" aria-label={full ? 'Show less of the title' : 'Show the full title'} onclick={() => (full = !full)} data-testid="title-toggle">
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
				</button>
			{/if}
		</div>
		<p class="meta">{view.difficulty} &middot; {view.genre}{#if view.seo?.directory} &middot; <a href={view.seo.directory} data-sveltekit-reload data-testid="lesson-directory">{view.seo.languageName} lessons</a>{/if}</p>
	</header>

	{#if framed}
		<!-- Starts closed, as Flutter's reader opens in reading view (isReadingView = true): the video appears on Play or the video button. -->
		<div class="media" data-media data-collapsed>
			{#if view.imageUrl}
				<img src={view.imageUrl} alt="" width="640" height="360" decoding="async" loading="lazy" fetchpriority="low" />
			{/if}
		</div>
	{/if}

	<!-- Real text in the initial HTML: one <p> per sentence, no per-word elements. -->
	<div id="lesson-text" class="text" tabindex="0" role="region" aria-label="Lesson text">
		{#each view.chunks as chunk, i (i)}
			<p data-i={i} data-start={view.starts?.[i]} aria-current={i === activeIndex ? 'true' : undefined}>{chunk}</p>
		{/each}
	</div>
</article>

<style>
	.lesson {
		max-inline-size: var(--measure);
		margin-inline: auto;
		padding: var(--space-4);
		padding-block-end: calc(var(--lesson-bar-h, 4.5rem) + 3rem);
	}
	.eyebrow {
		margin: 0 0 var(--space-1);
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.title-row {
		display: flex;
		gap: var(--space-2);
		align-items: flex-start;
	}
	h1 {
		flex: 1;
		min-inline-size: 0;
		font-size: clamp(1.5rem, 1.2rem + 1.5vw, 2.25rem);
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}
	h1.full {
		display: block;
	}
	.more {
		flex: none;
		display: grid;
		place-items: center;
		inline-size: 2.25rem;
		block-size: 2.25rem;
		margin-block-start: 0.2rem;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 50%;
		cursor: pointer;
	}
	.more:hover {
		background: var(--c-accent-soft);
	}
	.more:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.more svg {
		inline-size: 1.2rem;
		block-size: 1.2rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
		transition: transform var(--duration-fast) var(--ease-out);
	}
	.more[aria-expanded='true'] svg {
		transform: rotate(180deg);
	}
	.meta {
		margin: 0 0 var(--space-4);
		color: var(--c-muted);
		text-transform: capitalize;
	}
	.meta a {
		color: var(--c-link);
		text-transform: none;
	}
	.media {
		position: relative;
		inline-size: 100%;
		aspect-ratio: 16 / 9;
		margin-block-end: var(--space-4);
		background: var(--c-surface-subtle);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
		overflow: hidden;
	}
	.media img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
	.text {
		font-family: var(--reader-font);
		font-size: calc(1.25rem * var(--reader-scale));
		line-height: var(--reader-line-height);
		border-radius: var(--radius-lg);
	}
	.text p {
		margin: 0 0 var(--space-4);
		padding: var(--space-1) var(--space-2);
		border-radius: var(--radius-sm);
		overflow-wrap: anywhere;
		scroll-margin-block: 30vh;
		transition: background var(--duration-fast) var(--ease-out);
	}
	.text p[aria-current='true'] {
		background: var(--c-active);
	}
</style>
