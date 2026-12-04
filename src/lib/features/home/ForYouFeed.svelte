<script lang="ts" module>
	import type { CardManifest } from '$lib/domain/card';
	import type { InterestProfile, RecUser } from '$lib/domain/recommendation';
	import type { VocabularyItem } from '$lib/domain/vocabulary';

	export interface RankContext {
		uid: string;
		language: string;
		user: RecUser;
		vocab: ReadonlyMap<string, VocabularyItem>;
		interest?: InterestProfile;
		inferredLevel: string | null;
		seen: ReadonlySet<string>;
		manifest: CardManifest;
		/** The language's word counts (all-words.json), loaded for learners with 15 or more saved words; absent otherwise. */
		freq?: Record<string, [number, string]>;
	}
</script>

<script lang="ts">
	// For You (for_you_feed_section.dart + RecommendationBloc): an endless feed at the end of Home for signed-in learners. Ten
	// lessons at a time from the ranked pool; near the end of the page the next ten follow. When the pool runs out it refills
	// (_refillPool) with lessons not shown yet, the person's own lessons and further catalog pages, ranked with the same signals.
	import { untrack } from 'svelte';
	import { SECTIONS, toRec, type LessonCard, type Section } from '$lib/domain/card';
	import { parseWordFrequencies, rankLessons } from '$lib/domain/recommendation';
	import { ownCardsFromDocs } from '$lib/domain/own-lessons';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import SkeletonCards from '$lib/ui/SkeletonCards.svelte';
	import { loadPage } from './catalog-client';
	import LessonCardTile from './LessonCardTile.svelte';

	let { ranked, ctx, exclude = null }: { ranked: LessonCard[]; ctx: RankContext; exclude?: string | null } = $props();
	const t = i18n.t;
	const PAGE = 10;

	let shown = $state<LessonCard[]>([]);
	let queue: LessonCard[] = [];
	let offered = new Set<string>();
	let busy = $state(false);
	let done = $state(false);
	let ownLoaded = false;
	let nextPage: Partial<Record<Section, number>> = {};
	let sentinel = $state<HTMLElement | null>(null);

	function reset(): void {
		queue = ranked.filter((c) => c.id !== exclude);
		offered = new Set(queue.map((c) => c.id));
		shown = [];
		done = false;
		nextPage = Object.fromEntries(SECTIONS.map((s) => [s, 1]));
		more();
	}
	/**
	 * The same learner's ranking was widened (the pool's first ranking became the ranking of every lesson, see HomeView): the cards
	 * already rendered stay where they are; the lessons still waiting are replaced by the better ordered ones.
	 */
	function widen(): void {
		const have = new Set(shown.map((c) => c.id));
		const ids = new Set(ranked.map((c) => c.id));
		// Cards that came from elsewhere (the person's own lessons, paged sections) and still wait stay in line behind the ranked ones.
		const extra = queue.filter((c) => !ids.has(c.id));
		queue = [...ranked.filter((c) => c.id !== exclude && !have.has(c.id)), ...extra];
		offered = new Set([...have, ...queue.map((c) => c.id)]);
		if (done && queue.length > 0) done = false;
		if (!busy && shown.length < PAGE) void more();
	}
	// A new ranking (language, signals) starts the feed again; the same context with more candidates only widens it.
	let seenCtx: RankContext | null = null;
	let seenExclude: string | null | undefined;
	$effect(() => {
		void ranked;
		const c = ctx;
		const e = exclude;
		untrack(() => {
			const same = seenCtx === c && seenExclude === e && shown.length > 0;
			seenCtx = c;
			seenExclude = e;
			if (same) widen();
			else reset();
		});
	});

	/** _refillPool: the next candidates nobody has been offered yet, ranked. */
	async function refill(): Promise<void> {
		const fresh: LessonCard[] = [];
		if (!ownLoaded) {
			ownLoaded = true;
			try {
				const docs = await (await getBackend()).listOwnLessons(ctx.uid, ctx.language);
				fresh.push(...ownCardsFromDocs(docs, ctx.uid));
			} catch {
				// own lessons are optional here
			}
		}
		// A ranking of every lesson of the language has nothing left to page in: only the person's own lessons are new.
		const covered = ranked.length >= ctx.manifest.total;
		const pages = await Promise.all(
			SECTIONS.filter((s) => !covered && (nextPage[s] ?? 1) <= (ctx.manifest.sections[s]?.pages ?? 0)).map(async (s) => {
				const n = nextPage[s] ?? 1;
				nextPage = { ...nextPage, [s]: n + 1 };
				return loadPage(ctx.language, s, n);
			})
		);
		for (const p of pages) fresh.push(...p);
		const unseen = fresh.filter((c) => c.id && c.id !== exclude && !offered.has(c.id));
		for (const c of unseen) offered.add(c.id);
		if (unseen.length === 0) {
			// nothing new from any source: the feed has reached its end
			if (pages.every((p) => p.length === 0)) done = true;
			return;
		}
		const byId = new Map(unseen.map((c) => [c.id, c]));
		// The lessons still waiting stay ahead of the new ones (the app refills only an empty pool).
		queue = [...queue, ...rankLessons({ lessons: unseen.map((c) => ({ ...toRec(c), freq: parseWordFrequencies(ctx.freq?.[c.id]) })), vocab: ctx.vocab, user: ctx.user, interest: ctx.interest, inferredLevel: ctx.inferredLevel, seen: ctx.seen }).map(
			(r) => byId.get(r.id) as LessonCard
		)];
	}

	async function more(): Promise<void> {
		if (busy || done) return;
		busy = true;
		try {
			let tries = 0;
			while (queue.length < PAGE && !done && tries++ < 4) await refill();
			const page = queue.slice(0, PAGE);
			queue = queue.slice(PAGE);
			shown = [...shown, ...page];
			if (page.length === 0) done = true;
		} finally {
			busy = false;
		}
		// Still near the end (a short page): keep going, as the scroll listener would on the next frame.
		const el = sentinel;
		if (!done && el && el.getBoundingClientRect().top < innerHeight + 600) requestAnimationFrame(() => void more());
	}

	// The next page starts loading 600px before the end of the feed (_onScroll).
	$effect(() => {
		const el = sentinel;
		if (!el) return;
		const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void more(), { rootMargin: '600px' });
		io.observe(el);
		return () => io.disconnect();
	});
</script>

<section aria-labelledby="fy-h" data-testid="for-you-feed">
	<h2 id="fy-h">{t('For you')}</h2>
	<p class="sub">{t('Picked for your level & interests')}</p>
	<div class="grid" data-testid="for-you">{#each shown as c (c.id)}<LessonCardTile card={c} pool={ranked} />{/each}</div>
	{#if busy}<SkeletonCards count={shown.length === 0 ? 6 : 3} testid="for-you-skeleton" />{/if}
	{#if !done}<div class="sentinel" bind:this={sentinel} aria-hidden="true"></div>{/if}
	{#if done && shown.length > 0}<p class="sub end" data-testid="for-you-end">{t("You're all caught up")}</p>{/if}
</section>

<style>
	h2 {
		margin: 0;
	}
	.sub {
		margin: 0.15rem 0 0;
		color: var(--c-muted);
	}
	.end {
		margin-block-start: var(--space-4);
		text-align: center;
	}
	.grid {
		display: grid;
		gap: var(--space-4);
		grid-template-columns: repeat(auto-fill, minmax(15.5rem, 1fr));
		margin-block-start: var(--space-3);
	}
	.sentinel {
		block-size: 1px;
	}
</style>
