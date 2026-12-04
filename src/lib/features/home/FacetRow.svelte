<script lang="ts">
	// GenreFeedSection: a titled row of one genre, course type or section, paged sideways. `source` is the catalog path that holds
	// its pages (`genre/science`, `course/story`, `native`). A row starts from `initial` when the Home already has it (Immersion), or
	// downloads its first twelve lessons when it comes near the screen. A series shows one card (deduplicateSeries). Signed-in
	// learners with saved words see it ranked with the recommendation engine, as the app sorts it.
	import { onMount } from 'svelte';
	import type { LessonCard } from '$lib/domain/card';
	import { dedupeSeries } from '$lib/domain/series';
	import { i18n } from '$lib/state/i18n.svelte';
	import { loadHead, loadPage } from './catalog-client';
	import ScrollRow from './ScrollRow.svelte';

	let { title, source, language, count, pages, initial, pool, rank, testid, seeAll }: {
		title: string; source: string; language: string; count: number; pages: number; initial?: LessonCard[];
		pool?: readonly LessonCard[]; rank?: ((cards: LessonCard[]) => LessonCard[]) | null; testid: string; seeAll?: string;
	} = $props();
	const t = i18n.t;

	// The first lessons come from the Home; the Home keys this row by language, so they are read once.
	// svelte-ignore state_referenced_locally
	let items = $state<LessonCard[]>(initial ?? []);
	// svelte-ignore state_referenced_locally
	let loaded = $state(initial !== undefined);
	let busy = $state(false);
	let nextPage = 1;
	let section: HTMLElement;

	const hasMore = $derived(items.length < count && nextPage <= pages);
	const shown = $derived(dedupeSeries(rank ? rank(items) : items));
	/** The lessons a series sheet lists episodes from: this row's and the Home's. */
	const episodes = $derived([...items, ...(pool ?? [])]);
	const merge = (cards: LessonCard[]) => {
		const have = new Set(items.map((c) => c.id));
		items = [...items, ...cards.filter((c) => !have.has(c.id))];
	};

	async function more(): Promise<void> {
		if (busy || !hasMore || !loaded) return;
		busy = true;
		const n = nextPage++;
		try {
			merge(await loadPage(language, source, n));
		} finally {
			busy = false;
		}
	}
	// The head is fetched when the row is within a screen of the viewport (the app builds its sections lazily).
	onMount(() => {
		if (loaded) return;
		const io = new IntersectionObserver(
			(entries) => {
				if (!entries.some((e) => e.isIntersecting)) return;
				io.disconnect();
				void loadHead(language, source).then((cards) => {
					merge(cards);
					loaded = true;
				});
			},
			{ rootMargin: '600px' }
		);
		io.observe(section);
		return () => io.disconnect();
	});
</script>

<section bind:this={section} aria-label={title} hidden={loaded && shown.length === 0} data-testid={`facet-${testid}`}>
	<div class="head">
		<h2>{title}</h2>
		{#if seeAll}<a class="see-all" href={seeAll} data-testid={`see-all-${testid}`}>{t('See all')}<span class="vh"> {title}</span></a>{/if}
	</div>
	{#if loaded}
		<ScrollRow items={shown} pool={episodes} {hasMore} {busy} onmore={more} label={title} testid={`row-${testid}`} />
	{:else}
		<div class="skeleton" aria-hidden="true"></div>
	{/if}
</section>

<style>
	/* A grid item of the Home: its sideways-scrolling row must not widen the page. */
	section {
		min-inline-size: 0;
	}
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
	.skeleton {
		block-size: 12rem;
		margin-block-start: var(--space-3);
		background: var(--c-surface-subtle);
		border-radius: var(--radius-lg);
	}
</style>
