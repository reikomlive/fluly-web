<script lang="ts">
	// Recommended videos (recommended_videos_section.dart): the ranked lessons, videos only, each video once
	// (RecommendationVideoIdentity), without the one Today's plan already offers. A horizontal row.
	import type { LessonCard } from '$lib/domain/card';
	import { isVideoCard, uniqueVideos, videoIdentity } from '$lib/domain/video-identity';
	import { i18n } from '$lib/state/i18n.svelte';
	import LessonCardTile from './LessonCardTile.svelte';

	let { ranked, planLesson = null }: { ranked: LessonCard[]; planLesson?: LessonCard | null } = $props();
	const t = i18n.t;
	const excluded = $derived(planLesson ? videoIdentity(planLesson) : null);
	const videos = $derived(uniqueVideos(ranked, excluded).slice(0, 10));
	// The full list leaves out today's video too (_openAllVideos passes excludedVideoIdentity).
	const seeAll = $derived(`/home?videos=recommended${excluded && isVideoCard(planLesson!) ? `&exclude=${encodeURIComponent(excluded)}` : ''}`);
</script>

{#if videos.length > 0}
	<section aria-labelledby="rv-h" data-testid="recommended-videos">
		<div class="head">
			<h2 id="rv-h">{t('Recommended videos')}</h2>
			<a class="see-all" href={seeAll} data-testid="see-all-videos">{t('See all')}<span class="vh"> {t('Recommended videos')}</span></a>
		</div>
		<div class="row" data-testid="row-videos">
			{#each videos as c (c.id)}<div class="cell"><LessonCardTile card={c} pool={ranked} /></div>{/each}
		</div>
	</section>
{/if}

<style>
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
	}
	h2 {
		margin: 0;
	}
	.see-all {
		flex: none;
		font-size: 0.875rem;
		font-weight: 700;
		color: var(--c-accent);
		text-decoration: none;
	}
	.see-all:hover {
		text-decoration: underline;
	}
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	/* One row that scrolls sideways, snapping card by card. */
	.row {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: min(17rem, 78%);
		gap: var(--space-4);
		margin-block-start: var(--space-3);
		padding-block-end: var(--space-2);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-snap-type: x mandatory;
		scrollbar-width: thin;
	}
	.cell {
		scroll-snap-align: start;
		min-inline-size: 0;
	}
</style>
