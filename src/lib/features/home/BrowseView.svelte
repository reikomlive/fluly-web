<script lang="ts">
	// Browse (reached from Home): every lesson for the language by type. The bundled catalog by section (pages of 50, "Load more"
	// keeps focus) and public Firestore lessons (limit 50 with a cursor). Home is where content is discovered; the Library holds
	// only the person's own lessons, as in Flutter (library_screen.dart).
	import SkeletonCards from '$lib/ui/SkeletonCards.svelte';
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { SECTIONS, toCard, type CardManifest, type LessonCard, type Section } from '$lib/domain/card';
	import { parseLesson } from '$lib/domain/lesson';
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { loadManifest, loadPage } from './catalog-client';
	import { currentLearner } from './learner.svelte';
	import LessonCardTile from './LessonCardTile.svelte';

	const t = i18n.t;
	type Tab = Section | 'community';
	const TITLES: Record<Tab, string> = {
		guided: 'Guided courses', audio: 'Podcasts and audio', stories: 'Stories', native: 'Native videos', other: 'More lessons', community: 'Community lessons'
	};

	let manifest = $state<CardManifest | null>(null);
	let ready = $state(false);
	let tab = $state<Tab | null>(null);
	let items = $state<Partial<Record<Tab, LessonCard[]>>>({});
	let nextPage = $state<Partial<Record<Section, number>>>({});
	let cursor = $state<Partial<Record<'community', unknown | null | undefined>>>({});
	let busy = $state(false);
	let failed = $state(false);
	let listEl: HTMLElement | null = null;

	const learner = $derived(session.status === 'unknown' ? null : currentLearner());
	const languageName = $derived(learner ? (AVAILABLE_LANGUAGES.find(([c]) => c === learner.language)?.[1] ?? learner.language) : '');
	const tabs = $derived(
		[...SECTIONS.filter((s) => manifest?.sections[s]), 'community' as const].map((id) => ({
			id: id as Tab,
			label: t(TITLES[id as Tab]),
			count: id === 'community' ? null : (manifest?.sections[id as Section]?.count ?? 0)
		}))
	);
	const current = $derived(tab ? (items[tab] ?? []) : []);
	const total = $derived(tab && tab !== 'community' ? (manifest?.sections[tab]?.count ?? 0) : null);
	const hasMore = $derived(
		tab === null ? false : tab === 'community' ? cursor.community !== null : (nextPage[tab] ?? 1) <= (manifest?.sections[tab]?.pages ?? 0)
	);

	let loadedFor = '';
	$effect(() => {
		const l = learner;
		if (!l) return;
		const key = `${l.language}:${l.uid ?? 'guest'}`;
		if (key === loadedFor) return;
		loadedFor = key;
		items = {};
		nextPage = {};
		cursor = {};
		void (async () => {
			manifest = await loadManifest(l.language);
			ready = true;
			// /home/browse?type=<section> opens that type (the "See all" on a Home row).
			const asked = page.url.searchParams.get('type') as Tab | null;
			const valid = asked === 'community' || (asked !== null && manifest?.sections[asked as Section]) ? asked : null;
			const first = SECTIONS.find((s) => manifest?.sections[s]);
			await select((valid ?? first ?? 'community') as Tab);
		})();
	});

	async function select(next: Tab): Promise<void> {
		tab = next;
		failed = false;
		if ((items[next]?.length ?? 0) === 0 && (next === 'community' ? cursor.community === undefined : true)) await more(false);
	}

	/** Loads the next page of the selected tab. `focusFirst`: move focus to the first new card (keyboard users keep their place). */
	async function more(focusFirst: boolean): Promise<void> {
		const l = learner;
		if (!l || !tab || busy) return;
		busy = true;
		failed = false;
		const before = items[tab]?.length ?? 0;
		try {
			if (tab === 'community') {
				const page = await (await getBackend()).queryLessons(l.language, cursor.community ?? null);
				const cards = page.items.map((d) => toCard(parseLesson(d.data, d.id), String(d.data.userId ?? '')));
				items = { ...items, community: [...(items.community ?? []), ...cards] };
				cursor = { ...cursor, community: page.next };
			} else {
				const n = nextPage[tab] ?? 1;
				const cards = await loadPage(l.language, tab, n);
				items = { ...items, [tab]: [...(items[tab] ?? []), ...cards] };
				nextPage = { ...nextPage, [tab]: n + 1 };
			}
		} catch {
			failed = true;
		}
		busy = false;
		if (focusFirst) {
			await tick();
			listEl?.querySelectorAll<HTMLElement>('a[data-testid="lesson-card"]')[before]?.focus();
		}
	}
</script>

<section class="library" aria-labelledby="lib-h">
	<header>
		<a class="back" href="/home" data-testid="browse-back"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6" /></svg>{t('Home')}</a>
		<h1 id="lib-h">{t('All lessons')}</h1>
		{#if learner}<p class="sub">{t('Learning')} <strong>{languageName}</strong></p>{/if}
	</header>

	{#if ready}
		<div class="filters" role="tablist" aria-label={t('Type')}>
			{#each tabs as x (x.id)}
				<button type="button" role="tab" aria-selected={tab === x.id} class:on={tab === x.id} onclick={() => select(x.id)} data-testid={`type-${x.id}`}>
					{x.label}{#if x.count !== null} <span class="muted">({x.count})</span>{/if}
				</button>
			{/each}
		</div>

		<div class="list" bind:this={listEl} role="tabpanel" aria-live="polite" data-testid="browse-list">
			{#each current as c (c.id)}<LessonCardTile card={c} />{/each}
		</div>
		{#if busy}<SkeletonCards count={current.length === 0 ? 8 : 4} testid="browse-skeleton" />{/if}
		{#if tab && current.length === 0 && !busy && !failed}
			<p class="muted" data-testid="empty">{t('No lessons here yet.')}</p>
		{/if}
		{#if failed}<p role="alert" class="err">{t('Could not load lessons. Please try again.')}</p>{/if}
		{#if total !== null}<p class="muted" data-testid="shown">{current.length} / {total}</p>{/if}
		{#if hasMore || failed}
			<Button onclick={() => more(true)} disabled={busy} data-testid="load-more">{busy ? t('Loading...') : t('Load more')}</Button>
		{/if}
	{:else}
		<SkeletonCards count={8} testid="browse-skeleton" />
	{/if}
</section>

<style>
	.library {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 72rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2 {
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
	.sub,
	.muted {
		color: var(--c-muted);
		margin: 0;
	}
	.filters {
		display: flex;
		gap: var(--space-2);
		flex-wrap: wrap;
	}
	.filters button {
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		font: inherit;
		font-weight: 600;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		cursor: pointer;
		transition:
			background var(--duration-fast) var(--ease-out),
			border-color var(--duration-fast) var(--ease-out),
			transform var(--duration-fast) var(--ease-out);
	}
	.filters button:hover {
		border-color: var(--c-border-strong);
		background: var(--c-accent-soft);
	}
	.filters button.on {
		background: var(--c-accent-grad, var(--c-accent));
		color: var(--c-accent-text);
		border-color: transparent;
		box-shadow: var(--c-glow);
	}
	.filters button.on .muted {
		color: inherit;
		opacity: 0.9;
	}
	.list {
		display: grid;
		gap: var(--space-4);
		grid-template-columns: repeat(auto-fill, minmax(15.5rem, 1fr));
	}
	.err {
		color: var(--c-error);
	}
</style>
