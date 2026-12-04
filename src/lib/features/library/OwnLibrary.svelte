<script lang="ts">
	// My Library (screens/library/library_screen.dart): the signed-in person's own lessons in three sections, above the catalog.
	import SkeletonCards from '$lib/ui/SkeletonCards.svelte';
	import { ownCardsFromDocs, sectionOwn } from '$lib/domain/own-lessons';
	import type { LessonCard } from '$lib/domain/card';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { mergeResults, searchOwn } from '$lib/domain/lesson-search';
	import LessonCardTile from '../home/LessonCardTile.svelte';

	let { uid, language, refreshKey = 0, empty = $bindable(false) }: { uid: string; language: string; refreshKey?: number; empty?: boolean } = $props();
	const t = i18n.t;

	let cards = $state<LessonCard[]>([]);
	let status = $state<'loading' | 'ready' | 'failed'>('loading');
	const sections = $derived(sectionOwn(cards));
	const groups = $derived([
		{ id: 'imported', title: t('Imported Lessons'), list: sections.imported },
		{ id: 'stories', title: t('Saved Stories'), list: sections.stories },
		{ id: 'videos', title: t('Favorite Videos'), list: sections.videos }
	].filter((g) => g.list.length > 0));
	// Search over my lessons (title or genre); under five hits the published system lessons are added (loaded on the first query).
	let query = $state('');
	let remote = $state.raw<import('../home/remote-search.svelte').RemoteSearch | null>(null);
	let remoteLoad: Promise<import('../home/remote-search.svelte').RemoteSearch> | null = null;
	const mine = $derived(searchOwn(cards, query));
	const found = $derived(mergeResults(mine, remote?.cards ?? []));
	const searching = $derived(query.trim() !== '');
	$effect(() => {
		const q = query;
		const n = mine.length;
		if (q.trim() === '' && !remote) return;
		remoteLoad ??= import('../home/remote-search.svelte').then((m) => (remote = m.createRemoteSearch()));
		void remoteLoad.then((r) => r.update(q, n));
	});
	$effect(() => {
		empty = status === 'ready' && cards.length === 0;
	});

	function update(id: string, patch: Partial<LessonCard>) {
		cards = cards.map((c) => (c.id === id ? { ...c, ...patch } : c));
	}
	function remove(id: string) {
		cards = cards.filter((c) => c.id !== id);
	}

	let loadedFor = '';
	$effect(() => {
		const key = `${uid}:${language}:${refreshKey}`;
		if (key === loadedFor) return;
		loadedFor = key;
		status = 'loading';
		void (async () => {
			try {
				const docs = await (await getBackend()).listOwnLessons(uid, language);
				if (key !== loadedFor) return;
				cards = ownCardsFromDocs(docs, uid);
				status = 'ready';
			} catch {
				if (key !== loadedFor) return;
				status = 'failed';
			}
		})();
	});
</script>

<div class="own" data-testid="own-library">
	{#if status === 'loading'}
		<SkeletonCards count={4} testid="library-skeleton" />
	{:else if status === 'failed'}
		<p role="alert" class="err" data-testid="own-failed">{t('Failed to load lessons')}</p>
	{:else}
		{#if cards.length > 0}
			<div class="searchbar" role="search">
				<input type="search" bind:value={query} placeholder={t('Search library')} aria-label={t('Search library')} data-testid="library-search-input" />
			</div>
		{/if}
		{#if searching}
			<section aria-label={t('Search library')} data-testid="library-search-results">
				<p class="muted" role="status" data-testid={found.length === 0 && !remote?.pending ? 'library-search-none' : 'library-search-count'}>{remote?.pending ? '' : found.length === 0 ? t('No lessons here yet.') : t('{count} lessons', { count: found.length })}</p>
				<div class="grid">
					{#each found as c (c.id)}<LessonCardTile card={c} onupdate={update} onremove={remove} />{/each}
				</div>
			</section>
		{:else}
		{#each groups as g (g.id)}
			<section aria-labelledby={`own-${g.id}`} data-testid={`own-${g.id}`}>
				<h2 id={`own-${g.id}`}>
					<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
						{#if g.id === 'imported'}<path d="M12 3v12m0 0-4-4m4 4 4-4M5 21h14" />
						{:else if g.id === 'stories'}<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11" />
						{:else}<rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9 5 3-5 3z" />{/if}
					</svg>
					{g.title}
				</h2>
				<div class="grid">
					{#each g.list as c (c.id)}<LessonCardTile card={c} onupdate={update} onremove={remove} />{/each}
				</div>
			</section>
		{/each}
		{/if}
	{/if}
</div>

<style>
	.own {
		display: grid;
		gap: var(--space-6);
	}
	h2 {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin: 0 0 var(--space-3);
		font-size: 1.15rem;
		font-weight: 800;
		letter-spacing: -0.01em;
	}
	h2 svg {
		color: var(--c-accent);
	}
	.grid {
		display: grid;
		gap: var(--space-4);
		grid-template-columns: repeat(auto-fill, minmax(min(15.5rem, 100%), 1fr));
	}
	.searchbar input {
		inline-size: 100%;
		box-sizing: border-box;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
	}
	.searchbar input:focus-visible {
		outline: 2px solid var(--c-accent);
		outline-offset: 2px;
	}
	.muted {
		color: var(--c-muted);
		margin: 0;
	}
	.err {
		color: var(--c-error);
	}
</style>
