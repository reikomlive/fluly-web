<script lang="ts">
	// The app home: today's lesson, continue, for you and the content rows, ranked with the ported
	// recommendation engine. Browser-rendered, personalised for guests (shared preference keys) and signed-in people.
	import SkeletonCards from '$lib/ui/SkeletonCards.svelte';
	import { onMount } from 'svelte';
	import { SECTIONS, toRec, type LessonCard, type Section } from '$lib/domain/card';
		import { getLangCode } from '$lib/domain/language';
	import { parseWordFrequencies, rankLessons } from '$lib/domain/recommendation';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
		import { CONTENT_TYPES, DEFAULT_FILTERS, DIFFICULTY_OPTIONS, GENRE_CATEGORIES, LEVEL_OPTIONS, SORT_OPTIONS, capitalize, filterLessons, isFiltering, searchLessons, type HomeFilters } from '$lib/domain/home-filters';
	import { courseRows, genreRows } from '$lib/domain/facets';
	import { mergeResults } from '$lib/domain/lesson-search';
	import { knownWordCount } from '$lib/domain/home-header';
	import type { VocabularyItem } from '$lib/domain/vocabulary';
	import { parseLesson } from '$lib/domain/lesson';
	import { toCard } from '$lib/domain/card';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { loadAll, loadHead, loadManifest, loadPool, loadAllWords } from './catalog-client';
	import FacetRow from './FacetRow.svelte';
	import ForYouFeed, { type RankContext } from './ForYouFeed.svelte';
	import GuidedCourses from './GuidedCourses.svelte';
	import RecommendedVideos from './RecommendedVideos.svelte';
	import { currentLearner, loadVocabularyOnce, seenLessonIds } from './learner.svelte';
	import LessonCardTile from './LessonCardTile.svelte';
	import HomeGuide from './HomeGuide.svelte';
	import HomeHeader from './HomeHeader.svelte';
	import WeekCard from './WeekCard.svelte';
	import TodayPlanCard from './TodayPlanCard.svelte';
	import type { InterestProfile } from '$lib/domain/recommendation';
	import StoryCreator from './StoryCreator.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import ImportButton from '../library/ImportButton.svelte';
	import LessonFinder from './LessonFinder.svelte';
	import { knownWords } from './known.svelte';
	import type { TatoebaSet } from './tatoeba-client';

	const t = i18n.t;
	onMount(() => void import('$lib/analytics/analytics.svelte').then((m) => m.startAnalytics()));
	// null while loading; [] when the language has no bundled content.
	let loaded = $state(false);
	let empty = $state(false);
	let pool = $state<LessonCard[]>([]);
	let ranked = $state<LessonCard[]>([]);
	let heads = $state<Partial<Record<Section, LessonCard[]>>>({});
	// Every card of the language (all.json), loaded after the first paint; allReady is true once it arrived (or failed: the pool and heads then stand in).
	let allCards = $state.raw<LessonCard[]>([]);
	let allReady = $state(false);
	let signInOpen = $state(false);
	let filters = $state<HomeFilters>({ ...DEFAULT_FILTERS });
	let filterOpen = $state(false);
	// HomeScreen._updateFilters runs over every lesson of the language (all.json); until it arrives, the pool and the first page of every section
	const loadedCards = $derived([...new Map([...allCards, ...pool, ...Object.values(heads).flat()].map((c) => [c.id, c])).values()]);
	// LessonRepository.fetchTatoebaPlaylists: the Tatoeba playlist cards of the signed-in learner's language pair (Guided courses tabs and the filters).
	let tatoeba = $state.raw<TatoebaSet | null>(null);
	// _updateFilters filters [the Tatoeba cards, ...the lessons], the first id winning.
	const filtered = $derived(isFiltering(filters) ? filterLessons([...new Map([...(tatoeba?.reps ?? []), ...loadedCards].map((c) => [c.id, c])).values()], filters) : []);
	const choose = (patch: Partial<HomeFilters>) => {
		filters = { ...filters, ...patch };
		filterOpen = false;
	};
	// CommunityLessonsPreviewSection: shared lessons of the language ranked for this person (signed in only), the best ten
	let community = $state<LessonCard[]>([]);
	let communityDone = $state(false);
	let stopCommunity = () => {};
	const learner = $derived.by(() => {
		void session.revision; // a guest's language or level changes in the preference keys
		return session.status === 'unknown' ? null : currentLearner();
	});
	// The signed-in person's vocabulary, loaded with the content (null until then): the header's word count.
	let vocab = $state<Map<string, VocabularyItem> | null>(null);
	const known = $derived(vocab && learner?.signedIn ? knownWordCount(vocab.values(), learner.language) : null);
	let interest = $state<InterestProfile | undefined>(undefined);
	let seen = $state<ReadonlySet<string>>(new Set());
	let inferredLevel = $state<string | null>(null);
	/** The language's word counts (all-words.json) when the learner has 15 or more saved words: the vocabulary-coverage term of every ranking. */
	let wordFreq = $state.raw<Record<string, [number, string]>>({});
	let homeManifest = $state.raw<import('$lib/domain/card').CardManifest | null>(null);
	let planLessonId = $state<string | null>(null);
	let searching = $state(false);
	// All.json is the search corpus: opening the search box makes sure it is requested (it is memoized, so this costs nothing once loaded).
	$effect(() => {
		if (searching && learner) void loadAll(learner.language);
	});
	let query = $state('');
	const local = $derived(searchLessons(loadedCards, query));
	// Under five local hits the Firestore fallback adds published lessons (loaded on the first query only).
	let remote = $state.raw<import('./remote-search.svelte').RemoteSearch | null>(null);
	let remoteLoad: Promise<import('./remote-search.svelte').RemoteSearch> | null = null;
	const found = $derived(mergeResults(local, remote?.cards ?? []));
	$effect(() => {
		const q = searching ? query : '';
		const n = local.length;
		if (q.trim() === '' && !remote) return;
		remoteLoad ??= import('./remote-search.svelte').then((m) => (remote = m.createRemoteSearch()));
		void remoteLoad.then((r) => r.update(q, n));
	});

	// Flutter loads the playlists for a signed-in person only (HomeScreen._loadTatoebaPlaylists); a pair with no file has none.
	$effect(() => {
		const l = learner;
		const native = session.profile?.nativeLanguage || 'en';
		if (!l?.signedIn) {
			tatoeba = null;
			return;
		}
		let stale = false;
		void import('./tatoeba-client').then((m) => m.loadTatoebaSet(native, l.language)).then((set) => !stale && (tatoeba = set));
		return () => {
			stale = true;
			tatoeba = null;
		};
	});

	let loadedFor = '';
	$effect(() => {
		const l = learner;
		if (!l) return;
		const key = `${l.language}:${l.uid ?? 'guest'}`;
		if (key === loadedFor) return;
		loadedFor = key;
		loaded = false;
		empty = false;
		allCards = [];
		allReady = false;
		filters = { ...DEFAULT_FILTERS };
		void (async () => {
			const mine = key;
			// First render fetches the small manifest, the 160-entry recommendation pool and one short row per section.
			// Every card of the language starts downloading with the manifest, but nothing waits for it: the first paint uses the pool.
			let allDone: LessonCard[] | null = null;
			const allLoad = loadAll(l.language).then((a) => (allDone = a));
			const manifest = await loadManifest(l.language);
			if (mine !== loadedFor) return;
			if (!manifest) {
				empty = true;
				loaded = true;
				return;
			}
			const present = SECTIONS.filter((s) => manifest.sections[s]);
			const [poolCards, ...rowCards] = await Promise.all([loadPool(l.language), ...present.map((s) => loadHead(l.language, s))]);
			const backend = l.uid ? await getBackend() : null;
			const signals = l.uid ? await import('$lib/features/recommendation/signals') : null;
			// The vocabulary, the behavioural interest profile and the recent history (seen penalty) are the same data the mobile app ranks with.
			// Plus the trusted placement level (PlacementProfileService.loadTrustedAdaptiveLevel), as RecommendationBloc._loadLearnerSignals.
			const [vocab_, interest_, seen_, inferred_] =
				backend && signals && l.uid
					? await Promise.all([
							loadVocabularyOnce(backend, l.uid),
							signals.loadInterestProfile(backend, l.uid, getLangCode(l.language)),
							signals.loadRecentLessonIds(backend, l.uid, 30),
							signals.loadTrustedAdaptiveLevel(backend, l.uid, getLangCode(l.language))
						])
					: [new Map(), undefined, seenLessonIds(), null];
			if (mine !== loadedFor) return; // the language changed while this one loaded
			// Vocabulary coverage counts only with 15 or more saved words (hasUsefulVocabularyEvidence): only then are the pool's word
			// counts fetched, so new learners and guests never download them.
			const code = getLangCode(l.language);
			let learnedHere = 0;
			for (const v of vocab_.values()) if (v.status > 0 && getLangCode(v.language) === code) learnedHere++;
			const freq = l.uid && learnedHere >= 15 ? await loadAllWords(l.language) : {};
			if (mine !== loadedFor) return;
			wordFreq = freq;
			vocab = l.uid ? vocab_ : null;
			if (l.uid) knownWords.setVocabulary(l.uid, vocab_);
			interest = interest_;
			seen = seen_;
			inferredLevel = inferred_;
			// The candidates are all of the language's lessons (RecommendationBloc scores every loaded lesson). When all.json is already here
			// (usual for signed-in learners, who wait for their signals first) the first ranking uses it; otherwise the pool ranks first and
			// the feed upgrades to the full ranking without touching the cards it already rendered.
			const rankOf = (cards: LessonCard[]) => {
				const byId = new Map(cards.map((c) => [c.id, c]));
				return rankLessons({
					lessons: cards.map((c) => ({ ...toRec(c), freq: parseWordFrequencies(freq[c.id]) })),
					vocab: vocab_,
					user: l.rec,
					interest: interest_,
					inferredLevel: inferred_,
					seen: seen_
				}).map((r) => byId.get(r.id) as LessonCard);
			};
			const early = allDone as LessonCard[] | null;
			ranked = rankOf(early && early.length > 0 ? early : poolCards);
			if (early) allCards = early;
			allReady = early !== null;
			homeManifest = manifest;
			pool = poolCards;
			heads = Object.fromEntries(present.map((s, i) => [s, rowCards[i]]));
			empty = false;
			loaded = true;
			if (early === null) {
				const a = await allLoad;
				if (mine !== loadedFor) return;
				allCards = a;
				if (a.length > 0) ranked = rankOf(a);
				allReady = true;
			}
		})();
	});

	$effect(() => {
		const l = learner;
		if (!l || !l.signedIn || !loaded) return;
		const language = l.language;
		let off = false;
		void (async () => {
			const backend = await getBackend();
			const signals = await import('$lib/features/recommendation/signals');
			const [vocab, interest, inferred] = l.uid
				? await Promise.all([loadVocabularyOnce(backend, l.uid), signals.loadInterestProfile(backend, l.uid, getLangCode(language)), signals.loadTrustedAdaptiveLevel(backend, l.uid, getLangCode(language))])
				: [new Map(), undefined, null];
			if (off) return;
			stopCommunity = backend.watchCommunityLessons(
				language,
				(docs) => {
					// Ranked from the whole text, as the app scores its LessonModels.
					const cards = docs.map((d) => {
						const lesson = parseLesson(d.data, d.id);
						return { ...toCard(lesson, String(d.data.userId ?? '')), text: lesson.content };
					});
					const byId = new Map(cards.map((c) => [c.id, c]));
					community = rankLessons({ lessons: cards.map(toRec), vocab, user: l.rec, interest, inferredLevel: inferred }).slice(0, 10).map((r) => byId.get(r.id) as LessonCard);
					communityDone = true;
				},
				() => ((community = []), (communityDone = true))
			);
		})();
		return () => {
			off = true;
			stopCommunity();
			community = [];
			communityDone = false;
		};
	});

	const planLesson = $derived(planLessonId ? (ranked.find((c) => c.id === planLessonId) ?? loadedCards.find((c) => c.id === planLessonId) ?? null) : null);
	// The context the For You feed ranks its refills with (signed in only, as in the app).
	const feedCtx = $derived<RankContext | null>(
		learner?.signedIn && learner.uid && vocab && homeManifest
			? { uid: learner.uid, language: learner.language, user: learner.rec, vocab, interest, inferredLevel, seen, manifest: homeManifest, freq: wordFreq }
			: null
	);
	const ROW_TITLES: Record<Section, string> = { guided: 'Guided courses', audio: 'Podcasts and audio', stories: 'Stories', native: 'Native videos', other: 'More lessons' };
	// Guided courses and Immersion (the native videos) have their own paged rows below; the other sections stay a short grid.
	const rows = $derived(
		SECTIONS.filter((s) => s !== 'guided' && s !== 'native' && (heads[s]?.length ?? 0) > 0).map((s) => ({ id: s, title: t(ROW_TITLES[s]), items: (heads[s] ?? []).slice(0, 10) }))
	);
	// The genre rows (the first four categories with lessons) and the course rows (Stories, News, Bites, Grammar Tips) of the catalog.
	const genres = $derived(genreRows(homeManifest?.facets));
	const courses = $derived(courseRows(homeManifest?.facets));
	// _triggerSort: a signed-in learner with saved words sees each row ranked with the recommendation engine.
	const rankRow = $derived.by(() => {
		const l = learner;
		const v = vocab;
		if (!l?.signedIn || !v || v.size === 0) return null;
		return (cards: LessonCard[]): LessonCard[] => {
			// The section pages carry no metadata text: the same card of all.json (or the pool) does, once loaded.
			const meta = new Map([...pool, ...allCards].map((c) => [c.id, c.metaText]));
			const byId = new Map(cards.map((c) => [c.id, c]));
			return rankLessons({ lessons: cards.map((c) => ({ ...toRec({ ...c, metaText: c.metaText ?? meta.get(c.id) }), freq: parseWordFrequencies(wordFreq[c.id]) })), vocab: v, user: l.rec }).map((r) => byId.get(r.id) as LessonCard);
		};
	});
	void getLangCode;
</script>

<section class="home" aria-labelledby="home-h">
	<h1 id="home-h" class="vh">{t('Home')}</h1>
	{#if learner}
		<HomeHeader {learner} {known} {searching} onsearch={() => (searching = !searching)} onsignin={() => (signInOpen = true)} />
		{#if searching}
			<div class="searchbar" role="search">
				<!-- svelte-ignore a11y_autofocus -->
				<input type="search" bind:value={query} placeholder={t('Search library')} aria-label={t('Search library')} autofocus data-testid="home-search-input" />
			</div>
		{/if}
	{/if}

	<!-- One row: Filters (and Reset) at the start, the guest's sign-in card at the end, to save vertical space. -->
	{#if (loaded && !empty) || (learner && !learner.signedIn)}
		<div class="toolbar">
			{#if loaded && !empty}
				<div class="filterbar">
					<Button onclick={() => (filterOpen = true)} data-testid="hf-open">
						<svg class="fi" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
						{t('Filters')}{#if isFiltering(filters)} &middot; {t('{count} lessons', { count: filtered.length })}{/if}
					</Button>
					{#if isFiltering(filters) || filters.sort !== 'Newest'}<Button variant="quiet" onclick={() => (filters = { ...DEFAULT_FILTERS })} data-testid="hf-reset">{t('Reset')}</Button>{/if}
				</div>
			{/if}
			{#if learner && !learner.signedIn}
				<aside class="banner" data-testid="guest-banner">
					<span class="bi" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4.25 4.25 0 0 1-.5 8.5H7z" /><path d="M12 15.5v-5m-2.2 2.2L12 10.5l2.2 2.2" /></svg></span>
					<p>{t('Sign in to keep your words and progress on every device.')}</p>
					<Button variant="primary" onclick={() => (signInOpen = true)}>{t('Sign in')}</Button>
				</aside>
			{/if}
		</div>
	{/if}

	{#if !loaded}
		<SkeletonCards count={8} testid="home-skeleton" />
	{:else if empty}
		<p class="status" role="status" data-testid="no-content">{t('No lessons yet for this language. Try another language.')}</p>
	{:else}
		{#if searching && query.trim() !== ''}
			<section aria-label={t('Search library')} data-testid="search-results">
				<p class="status" role="status" data-testid={found.length === 0 && !remote?.pending ? 'search-none' : 'search-count'}>{remote?.pending ? '' : found.length === 0 ? t('No lessons here yet.') : t('{count} lessons', { count: found.length })}</p>
				<div class="grid">{#each found.slice(0, 60) as c (c.id)}<LessonCardTile card={c} />{/each}</div>
				<p><a href="/home/browse">{t('Browse all lessons')}</a></p>
			</section>
		{:else if isFiltering(filters)}
			<section aria-label={t('Filters')} data-testid="hf-results">
				{#if filtered.length === 0}
					<div class="status empty" data-testid="hf-none">
						<p>{t('No lessons here yet.')}</p>
						<Button onclick={() => (filters = { ...DEFAULT_FILTERS })} data-testid="hf-clear">{t('Clear filters')}</Button>
					</div>
				{/if}
				<div class="grid">{#each filtered.slice(0, 60) as c (c.id)}<LessonCardTile card={c} />{/each}</div>
				<p><a href="/home/browse">{t('Browse all lessons')}</a></p>
			</section>
		{:else}
		{#if learner}
			<div class="top" class:solo={!learner.signedIn}>
				<TodayPlanCard {learner} {ranked} cards={loadedCards} catalogReady={allReady} vocab={vocab ?? new Map()} {interest} {seen} onchoose={(id) => (planLessonId = id)} />
				{#if learner.signedIn}<WeekCard />{/if}
			</div>
		{/if}
		<!-- Flutter's buildAppDownloadButton (kIsWeb && !isDesktop): the latest Android build, on phones only. -->
		<a class="get-app" href="https://github.com/reikomlive/download-fluly/releases/latest/download/Fluly-arm64-v8a-release.apk" rel="noopener" data-testid="home-get-app">{t('Download for Android')} <span aria-hidden="true">↗</span></a>
		<HomeGuide guided={heads.guided ?? []} all={loadedCards} />
		{#if learner?.signedIn}<RecommendedVideos {ranked} {planLesson} />{/if}
		{#if learner && homeManifest?.sections.guided}
			{#key learner.language}
				<GuidedCourses title={t('Guided courses')} language={learner.language} uid={learner.uid} initial={heads.guided ?? []} count={homeManifest.sections.guided.count} pages={homeManifest.sections.guided.pages} pool={loadedCards} seeAll="/home/browse?type=guided" tatoeba={tatoeba?.reps ?? []} />
			{/key}
		{/if}
		{#if learner && homeManifest?.sections.native}
			{#key learner.language}
				<FacetRow title={t('Immersion')} source="native" language={learner.language} count={homeManifest.sections.native.count} pages={homeManifest.sections.native.pages} initial={heads.native ?? []} pool={loadedCards} rank={rankRow} testid="native" seeAll="/home/browse?type=native" />
			{/key}
		{/if}
		{#each rows as r (r.id)}
			<section aria-label={r.title}>
				<div class="row-head">
					<h2>{r.title}</h2>
					<a class="see-all" href={`/home/browse?type=${r.id}`} data-testid={`see-all-${r.id}`}>{t('See all')}<span class="vh"> {r.title}</span></a>
				</div>
				<div class="grid" data-testid={`row-${r.id}`}>{#each r.items as c (c.id)}<LessonCardTile card={c} pool={loadedCards} />{/each}</div>
			</section>
		{/each}
		{#if learner}
			{#key learner.language}
				{#each genres as g (g.facet)}
					<FacetRow title={t(g.title)} source={g.facet} language={learner.language} count={homeManifest?.facets?.[g.facet]?.count ?? 0} pages={homeManifest?.facets?.[g.facet]?.pages ?? 0} pool={loadedCards} rank={rankRow} testid={g.facet.replace('/', '-')} />
				{/each}
				{#each courses as g (g.facet)}
					<FacetRow title={t(g.title)} source={g.facet} language={learner.language} count={homeManifest?.facets?.[g.facet]?.count ?? 0} pages={homeManifest?.facets?.[g.facet]?.pages ?? 0} pool={loadedCards} rank={rankRow} testid={g.facet.replace('/', '-')} />
				{/each}
			{/key}
		{/if}
		<StoryCreator />
		{#if learner?.signedIn && communityDone && community.length > 0}
			<section aria-labelledby="cl-h" data-testid="community-preview">
				<h2 id="cl-h"><a href="/community/feed">{t('Community lessons')}</a></h2>
				<p class="sub">{t('Picked for your level & interests')}</p>
				<div class="grid" data-testid="row-community">{#each community as c (c.id)}<LessonCardTile card={c} community />{/each}</div>
			</section>
		{/if}
		{#if feedCtx}<ForYouFeed {ranked} ctx={feedCtx} exclude={planLessonId} />{/if}
		<p><a href="/home/browse" data-testid="see-library">{t('Browse all lessons')}</a></p>
		{/if}
	{/if}
</section>

{#snippet group(title: string, current: string, options: ReadonlyArray<readonly [value: string, label: string]>, key: keyof HomeFilters)}
			<fieldset class="opts"><legend>{t(title)}</legend>
				{#each options as [value, label] (value)}<button type="button" class="opt" aria-pressed={key === 'level' ? current.toUpperCase().includes(value.toUpperCase()) : current === value} onclick={() => choose({ [key]: value })} data-testid={`hf-${key}-${value}`}>{label}</button>{/each}
			</fieldset>
		{/snippet}
{#if filterOpen}
	<Modal title={t('Filters')} onclose={() => (filterOpen = false)} testid="hf-dialog">
		{@render group('Content type', filters.global, CONTENT_TYPES.map((v) => [v, t(v)] as const), 'global')}
		{@render group('Level', filters.level, LEVEL_OPTIONS.map((v) => [v, t(v)] as const), 'level')}
		{@render group('Difficulty', filters.difficulty, DIFFICULTY_OPTIONS.map((v) => [v, t(v === 'All' ? v : capitalize(v))] as const), 'difficulty')}
		{@render group('Genre', filters.genre, [['All', t('All')] as const, ...GENRE_CATEGORIES.map(([n, k]) => [k, t(n)] as const)], 'genre')}
		{@render group('Sort', filters.sort, SORT_OPTIONS.map((v) => [v, t(v)] as const), 'sort')}
		<div class="end"><Button variant="quiet" onclick={() => (choose({ ...DEFAULT_FILTERS }))} data-testid="hf-dialog-reset">{t('Reset')}</Button></div>
	</Modal>
{/if}
{#if learner}<ImportButton floating uid={learner.signedIn ? (learner.uid ?? null) : null} language={learner.language} onsignin={() => (signInOpen = true)} />{/if}
{#if learner && loaded && !empty}<LessonFinder {learner} cards={loadedCards} {vocab} {seen} {inferredLevel} />{/if}
{#if signInOpen}<SignInDialog onclose={() => (signInOpen = false)} />{/if}

<style>
	.get-app {
		justify-self: center;
		padding: var(--space-3) var(--space-5, 1.5rem);
		font-weight: 700;
		color: var(--c-text);
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		box-shadow: var(--c-shadow);
	}
	@media (min-width: 769px) {
		.get-app {
			display: none;
		}
	}
	.row-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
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
	.filterbar,
	.end {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.end {
		justify-content: flex-end;
		margin-block-start: var(--space-3);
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
		transition:
			background var(--duration-fast) var(--ease-out),
			border-color var(--duration-fast) var(--ease-out),
			transform var(--duration-fast) var(--ease-out);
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
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.searchbar input {
		inline-size: 100%;
		box-sizing: border-box;
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: 999px;
	}
	.searchbar input:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.empty {
		display: grid;
		justify-items: start;
		gap: var(--space-3);
	}
	.empty p {
		margin: 0;
	}
	.sub {
		margin: 0;
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.home {
		display: grid;
		gap: var(--space-6);
		max-inline-size: 74rem;
		margin-inline: auto;
		/* Room under the last row for the floating Import button. */
		padding: var(--space-6) var(--space-4) 6rem;
	}
	h1,
	h2 {
		margin: 0;
	}
	/* One bar: Filters at the start, the guest card filling the rest of the row at the same height. */
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-3);
		align-items: stretch;
	}
	.toolbar .filterbar {
		display: flex;
		flex: none;
		gap: var(--space-2);
	}
	.toolbar .filterbar :global(.btn) {
		block-size: 100%;
		padding-inline: 1.1rem;
		border-radius: 999px;
	}
	.fi {
		inline-size: 1.1rem;
		block-size: 1.1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
	}
	.banner {
		display: flex;
		flex: 1 1 26rem;
		gap: var(--space-3);
		align-items: center;
		min-inline-size: 0;
		padding: 0.3rem 0.3rem 0.3rem 0.45rem;
		background: linear-gradient(100deg, var(--c-accent-soft), color-mix(in srgb, var(--c-gold-soft) 70%, var(--c-surface)));
		border: 1px solid var(--c-border);
		border-radius: 999px;
	}
	.bi {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.1rem;
		block-size: 2.1rem;
		color: var(--c-accent);
		background: var(--c-surface);
		border-radius: 50%;
	}
	.bi svg {
		inline-size: 1.15rem;
		block-size: 1.15rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.banner p {
		flex: 1;
		margin: 0;
		font-size: 0.9rem;
		font-weight: 500;
		line-height: 1.35;
		color: var(--c-text);
	}
	.banner :global(.btn) {
		flex: none;
		border-radius: 999px;
	}
	/* Phones: only the Sign in button, at the end of the Filters row. */
	@media (max-width: 40rem) {
		.banner {
			flex: none;
			margin-inline-start: auto;
			padding: 0;
			background: none;
			border: 0;
			box-shadow: none;
		}
		.bi {
			display: none;
		}
		.banner p {
			position: absolute;
			inline-size: 1px;
			block-size: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
	}
	.grid {
		display: grid;
		gap: var(--space-4);
		grid-template-columns: repeat(auto-fill, minmax(15.5rem, 1fr));
		margin-block-start: var(--space-3);
	}
	.top {
		display: grid;
		gap: var(--space-4);
		align-items: stretch;
	}
	.top.solo {
		max-inline-size: 35rem;
	}
	@media (min-width: 52rem) {
		.top:not(.solo) {
			grid-template-columns: 1fr 1fr;
		}
	}
	.status {
		color: var(--c-muted);
	}
</style>
