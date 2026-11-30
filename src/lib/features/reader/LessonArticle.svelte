<script lang="ts">
	import type { LessonView } from '$lib/domain/lesson-view';

	let { view, activeIndex = -1 }: { view: LessonView; activeIndex?: number } = $props();
	// Video and YouTube lessons need a frame; direct audio plays through an <audio> element with no frame.
	const framed = $derived(
		view.mediaKind === 'video' ||
			view.mediaKind === 'youtube-audio' ||
			(view.mediaKind === 'audio' && (/youtu/i.test(view.mediaUrl ?? '') || view.id.startsWith('yt_')))
	);
</script>

<article class="lesson" lang={view.lang} dir={view.dir} data-lesson-id={view.id}>
	<header class="head">
		{#if view.seriesTitle}<p class="eyebrow">{view.seriesTitle}</p>{/if}
		<h1>{view.title}</h1>
		<p class="meta">{view.difficulty} &middot; {view.genre}</p>
	</header>

	{#if framed}
		<div class="media" data-media>
			{#if view.imageUrl}
				<img src={view.imageUrl} alt="" width="640" height="360" decoding="async" fetchpriority="low" />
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
	h1 {
		font-size: clamp(1.5rem, 1.2rem + 1.5vw, 2.25rem);
		overflow-wrap: anywhere;
	}
	.meta {
		margin: 0 0 var(--space-4);
		color: var(--c-muted);
		text-transform: capitalize;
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
