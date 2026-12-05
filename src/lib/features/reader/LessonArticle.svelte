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
			<h1 id="lesson-title" class:full bind:this={titleEl} title={view.seriesTitle ? `${view.seriesTitle}: ${view.title}` : view.title}>{view.title}</h1>
			{#if cut}
				<button type="button" class="more" aria-expanded={full} aria-controls="lesson-title" aria-label={full ? 'Show less of the title' : 'Show the full title'} onclick={() => (full = !full)} data-testid="title-toggle">
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
				</button>
			{/if}
		</div>
		<p class="meta"><span class="level">{view.difficulty} &middot; {view.genre}</span>{#if view.seo?.directory}<span class="level"> &middot; </span><a href={view.seo.directory} data-sveltekit-reload data-testid="lesson-directory">{view.seo.languageName} lessons</a>{/if}</p>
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
		font-size: clamp(1.25rem, 1.05rem + 0.8vw, 1.6rem);
		line-height: 1.25;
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
	/* Level and genre are left out of the header at every width: the title and the language lessons link are enough. */
	.level {
		display: none;
	}
	.meta {
		margin: var(--space-1) 0 var(--space-3);
		font-size: 0.875rem;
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
	/* Desktop: the title and the meta share one line with the buttons at the top (the back pill at the start, the reader buttons at the end).
	   The series name is in the playlist panel header and in the title attribute, so its own line goes. The reader sets --reader-account-w
	   from the buttons' real width; --reader-panel is the playlist column (0 without it). */
	@media (min-width: 1100px) {
		.head {
			position: absolute;
			inset-block-start: var(--space-3);
			/* Centred over the reading text (--head-c is its centre, --head-w its width), but never under the back pill or the buttons. */
			--head-c: 50%;
			--head-w: calc(var(--measure) - var(--space-4) * 2);
			inset-inline: max(8.25rem, calc(var(--head-c) - var(--head-w) / 2)) max(calc(100% - var(--head-c) - var(--head-w) / 2), calc(var(--reader-panel, 0px) + var(--space-3) * 2 + var(--reader-account-w, 24rem)));
			z-index: 5;
			display: flex;
			justify-content: center;
			gap: var(--space-3);
			align-items: center;
			min-block-size: 2.375rem;
			pointer-events: none;
		}
		.head a {
			pointer-events: auto;
		}
		.eyebrow,
		.more,
		.level {
			display: none;
		}
		:global(html[data-reader-list]) .head {
			--head-w: calc(var(--reader-w) - var(--space-4) * 2);
		}
		/* While the video plays, the text is centred under the widened video, in the column left of the playlist. */
		:global(html[data-reader-playing]) .head {
			--head-c: calc((100% - var(--reader-panel, 0px)) / 2);
		}
		.title-row {
			display: contents;
		}
		h1,
		h1.full {
			flex: 0 1 auto;
			display: block;
			min-inline-size: 5rem;
			margin: 0;
			font-size: 0.9375rem;
			font-weight: 600;
			line-height: 1.3;
			white-space: nowrap;
			text-overflow: ellipsis;
			overflow: hidden;
			pointer-events: auto;
		}
		.meta {
			flex: 0 100 auto;
			min-inline-size: 0;
			margin: 0;
			font-size: 0.8125rem;
			white-space: nowrap;
			text-overflow: ellipsis;
			overflow: hidden;
		}
	}
	:global(html[data-reader-fs]) .head {
		visibility: hidden;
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
