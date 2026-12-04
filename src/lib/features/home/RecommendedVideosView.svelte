<script lang="ts">
	// The "See all" screen of Recommended videos (RecommendedVideosScreen in recommended_videos_section.dart): the ranked videos of
	// the recommendation engine, each once and without today's (?exclude=<video identity>), a search over title, genre, series and
	// tags, a filters sheet (level, difficulty, genre, sort Recommended / Newest / Oldest) and further recommendations: the next
	// pages of the catalog's video sections are ranked with the same signals, near the end of the list or on "Load more recommendations".
	import SkeletonCards from '$lib/ui/SkeletonCards.svelte';
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { isVideoCard } from '$lib/domain/video-identity';
	import { ownCardsFromDocs } from '$lib/domain/own-lessons';
	import type { LessonCard, Section } from '$lib/domain/card';
	import { DIFFICULTY_OPTIONS, GENRE_CATEGORIES, LEVEL_OPTIONS, capitalize } from '$lib/domain/home-filters';
	import { DEFAULT_VIDEO_FILTERS, VIDEO_SORTS, filterRecommendedVideos, hasActiveVideoFilters, type VideoFilters } from '$lib/domain/recommended-videos';
	import { getBackend } from '$lib/firebase/backend';
	import { loadRanking, type Ranking } from '$lib/features/recommendation/ranking';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { loadPage } from './catalog-client';
	import { currentLearner } from './learner.svelte';
	import LessonCardTile from './LessonCardTile.svelte';

	const t = i18n.t;
	/** Sections that can hold videos: the next recommendations come from their further pages. */
	const VIDEO_SECTIONS: readonly Section[] = ['guided', 'native', 'other'];
	const excluded = page.url.searchParams.get('exclude');

	const learner = $derived(session.status === 'unknown' ? null : currentLearner());
	let ranking = $state.raw<Ranking | null>(null);
	let all = $state<LessonCard[]>([]);
	let phase = $state<'loading' | 'ready' | 'error'>('loading');
	let busy = $state(false);
	let reachedMax = $state(false);
	let filters = $state<VideoFilters>({ ...DEFAULT_VIDEO_FILTERS });
	let searchOpen = $state(false);
	let searchInput = $state<HTMLInputElement | null>(null);
	let searchBtn = $state<HTMLButtonElement | null>(null);
	let filterBtn = $state<HTMLButtonElement | null>(null);
	let sheetOpen = $state(false);
	let sentinel = $state<HTMLElement | null>(null);
	let offered = new Set<string>();
	let nextPage: Partial<Record<Section, number>> = {};
	let ownLoaded = false;

	const videos = $derived(filterRecommendedVideos(all, filters, excluded));
	const filtering = $derived(hasActiveVideoFilters(filters));

	let loadedFor = '';
	$effect(() => {
		const l = learner;
		if (!l) return;
		const key = `${l.language}:${l.uid ?? 'guest'}`;
		if (key === loadedFor) return;
		loadedFor = key;
		phase = 'loading';
		all = [];
		reachedMax = false;
		ownLoaded = false;
		nextPage = {};
		void loadRanking(l).then(
			(r) => {
				if (key !== loadedFor) return;
				ranking = r;
				all = r ? r.ranked.filter(isVideoCard) : [];
				offered = new Set(r?.ranked.map((c) => c.id));
				reachedMax = r === null;
				phase = 'ready';
			},
			() => key === loadedFor && (phase = 'error')
		);
	});

	/** RecommendationPageRequested: the next candidates nobody was offered yet, ranked, appended after those already listed. */
	async function more(): Promise<void> {
		const l = learner;
		const r = ranking;
		if (!l || !r || busy || reachedMax) return;
		busy = true;
		try {
			const fresh: LessonCard[] = [];
			if (l.uid && !ownLoaded) {
				ownLoaded = true;
				try {
					fresh.push(...ownCardsFromDocs(await (await getBackend()).listOwnLessons(l.uid, l.language), l.uid));
				} catch {
					// own lessons are optional here
				}
			}
			const pages = await Promise.all(
				VIDEO_SECTIONS.filter((s) => r.ranked.length < r.manifest.total && (nextPage[s] ?? 1) <= (r.manifest.sections[s]?.pages ?? 0)).map((s) => {
					const n = nextPage[s] ?? 1;
					nextPage[s] = n + 1;
					return loadPage(l.language, s, n);
				})
			);
			for (const p of pages) fresh.push(...p);
			const unseen = fresh.filter((c) => c.id && !offered.has(c.id));
			for (const c of unseen) offered.add(c.id);
			const newVideos = r.rank(unseen.filter(isVideoCard));
			all = [...all, ...newVideos];
			if (r.ranked.length >= r.manifest.total || VIDEO_SECTIONS.every((s) => (nextPage[s] ?? 1) > (r.manifest.sections[s]?.pages ?? 0))) reachedMax = true;
		} catch {
			reachedMax = true;
		} finally {
			busy = false;
		}
		await tick();
		check();
	}

	/** _requestMoreIfNeeded: with no search or facet active, the next recommendations start loading 500px before the end. */
	function check(): void {
		if (phase !== 'ready' || filtering || busy || reachedMax || !sentinel) return;
		if (sentinel.getBoundingClientRect().top < innerHeight + 500) void more();
	}
	$effect(() => {
		const el = sentinel;
		if (!el) return;
		const io = new IntersectionObserver(() => check(), { rootMargin: '500px' });
		io.observe(el);
		return () => io.disconnect();
	});
	$effect(() => {
		void filtering;
		void videos.length;
		void phase;
		void tick().then(check);
	});

	async function toggleSearch(): Promise<void> {
		searchOpen = !searchOpen;
		if (!searchOpen) {
			filters = { ...filters, query: '' };
			searchBtn?.focus();
		} else {
			await tick();
			searchInput?.focus();
		}
	}
	const choose = (patch: Partial<VideoFilters>) => (filters = { ...filters, ...patch });
	function closeSheet(): void {
		sheetOpen = false;
		queueMicrotask(() => filterBtn?.focus());
	}
	const noneMessage = $derived(all.length === 0 ? t('No recommended videos yet.') : t('No videos match your search or filters.'));
</script>

<section class="screen" aria-labelledby="rv-h">
	<header>
		<a class="back" href="/home" data-testid="browse-back"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6" /></svg>{t('Home')}</a>
		<div class="bar">
			<h1 id="rv-h">{t('Recommended videos')}</h1>
			<div class="actions">
				<button type="button" class="icon" bind:this={searchBtn} aria-label={searchOpen ? t('Close search') : t('Search recommended videos')} aria-expanded={searchOpen} onclick={toggleSearch} data-testid="rv-search-toggle">
					<svg viewBox="0 0 24 24" aria-hidden="true">{#if searchOpen}<path d="M6 6l12 12M18 6L6 18" />{:else}<circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" />{/if}</svg>
				</button>
				<button type="button" class="icon" bind:this={filterBtn} aria-label={t('Filters')} aria-haspopup="dialog" onclick={() => (sheetOpen = true)} data-testid="rv-filters">
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
				</button>
			</div>
		</div>
		{#if searchOpen}
			<div class="search" role="search">
				<input type="search" bind:this={searchInput} value={filters.query} oninput={(e) => choose({ query: e.currentTarget.value })} placeholder={t('Search recommended videos')} aria-label={t('Search recommended videos')} data-testid="rv-search" />
				{#if filters.query !== ''}<button type="button" class="icon clear" aria-label={t('Clear search')} onclick={() => { choose({ query: '' }); searchInput?.focus(); }} data-testid="rv-search-clear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>{/if}
			</div>
		{/if}
	</header>

	{#if phase === 'loading'}
		<SkeletonCards count={8} testid="rv-skeleton" />
	{:else if phase === 'error'}
		<p class="status" role="alert" data-testid="rv-error">{t('Could not load recommended videos.')}</p>
	{:else}
		{#if videos.length === 0 && !busy}
			<div class="status" role="status" data-testid="rv-none">
				<p>{noneMessage}</p>
				{#if !reachedMax}<Button onclick={() => void more()} data-testid="rv-more">{t('Load more recommendations')}</Button>{/if}
			</div>
		{:else}
			<p class="vh" role="status" data-testid="rv-count">{t('{count} lessons', { count: videos.length })}</p>
			<div class="list" data-testid="rv-list">{#each videos as c (c.id)}<LessonCardTile card={c} pool={all} />{/each}</div>
			{#if busy}<SkeletonCards count={4} testid="rv-skeleton-more" />{:else if !reachedMax}
				<div class="more"><Button variant="quiet" onclick={() => void more()} data-testid="rv-more">{t('Load more recommendations')}</Button></div>
			{/if}
		{/if}
		{#if !reachedMax && !filtering}<div class="sentinel" bind:this={sentinel} aria-hidden="true"></div>{/if}
	{/if}
</section>

{#snippet group(title: string, current: string, options: ReadonlyArray<readonly [value: string, label: string]>, key: keyof VideoFilters)}
	<fieldset class="opts"><legend>{t(title)}</legend>
		{#each options as [value, label] (value)}<button type="button" class="opt" aria-pressed={current === value} onclick={() => choose({ [key]: value })} data-testid={`rv-${key}-${value}`}>{label}</button>{/each}
	</fieldset>
{/snippet}
{#if sheetOpen}
	<Modal title={t('Filters')} onclose={closeSheet} testid="rv-sheet" sheet>
		{@render group('Level', filters.level, LEVEL_OPTIONS.map((v) => [v, t(v)] as const), 'level')}
		{@render group('Difficulty', filters.difficulty, DIFFICULTY_OPTIONS.map((v) => [v, t(v === 'All' ? v : capitalize(v))] as const), 'difficulty')}
		{@render group('Genre', filters.genre, [['All', t('All')] as const, ...GENRE_CATEGORIES.map(([n, k]) => [k, t(n)] as const)], 'genre')}
		{@render group('Sort', filters.sort, VIDEO_SORTS.map((v) => [v, t(v)] as const), 'sort')}
		<div class="end"><Button variant="quiet" onclick={() => (filters = { ...DEFAULT_VIDEO_FILTERS, query: filters.query })} data-testid="rv-reset">{t('Reset')}</Button></div>
	</Modal>
{/if}

<style>
	.screen {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 72rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1 {
		margin: 0;
	}
	.back {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		inline-size: fit-content;
		margin-block-end: var(--space-2);
		font-weight: 600;
		color: var(--c-accent);
		text-decoration: none;
	}
	.back:hover {
		text-decoration: underline;
	}
	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.actions {
		display: flex;
		gap: var(--space-2);
	}
	.icon {
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 50%;
		cursor: pointer;
	}
	.icon:hover {
		background: var(--c-accent-soft);
		border-color: var(--c-border-strong);
	}
	.icon svg {
		inline-size: 1.25rem;
		block-size: 1.25rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
	}
	.search {
		position: relative;
		margin-block-start: var(--space-3);
	}
	.search input {
		inline-size: 100%;
		box-sizing: border-box;
		min-block-size: 2.75rem;
		padding-inline: var(--space-4) 3.25rem;
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: 999px;
	}
	.search input:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.clear {
		position: absolute;
		inset-block-start: 0;
		inset-inline-end: 0;
		border: 0;
		background: none;
	}
	.list {
		display: grid;
		gap: var(--space-4);
		grid-template-columns: repeat(auto-fill, minmax(15.5rem, 1fr));
	}
	.status {
		display: grid;
		justify-items: center;
		gap: var(--space-3);
		color: var(--c-muted);
		text-align: center;
	}
	.status p {
		margin: 0;
	}
	.more {
		display: flex;
		justify-content: center;
	}
	.sentinel {
		block-size: 1px;
	}
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.opts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin: 0 0 var(--space-3);
		padding: 0;
		border: 0;
	}
	.opts legend {
		margin-block-end: var(--space-2);
		color: var(--c-muted);
		font-weight: 700;
		font-size: 0.875rem;
	}
	.opt {
		padding: var(--space-1) var(--space-3);
		font: inherit;
		font-size: 0.9rem;
		font-weight: 500;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		cursor: pointer;
	}
	.opt:hover {
		border-color: var(--c-border-strong);
		background: var(--c-accent-soft);
	}
	.opt[aria-pressed='true'] {
		background: var(--c-accent-grad, var(--c-accent));
		color: var(--c-accent-text);
		border-color: transparent;
		font-weight: 700;
		box-shadow: var(--c-glow);
	}
	.end {
		display: flex;
		justify-content: flex-end;
		margin-block-start: var(--space-3);
	}
</style>
