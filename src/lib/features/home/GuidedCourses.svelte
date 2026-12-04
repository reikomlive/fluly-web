<script lang="ts">
	// GuidedCoursesSection: the guided courses with the tabs All / Beginner / Intermediate / Advanced / Imported. A tab filters the
	// loaded lessons by level (one card per series); the row asks the catalog for the next page of guided lessons when its end
	// is near, so a tab that is short on lessons keeps loading until the catalog has no more. Imported is the person's own lessons.
	import type { LessonCard } from '$lib/domain/card';
	import { ownCardsFromDocs } from '$lib/domain/own-lessons';
	import { dedupeSeries } from '$lib/domain/series';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { loadPage } from './catalog-client';
	import ScrollRow from './ScrollRow.svelte';

	let { title, language, uid, initial, count, pages, pool, seeAll, tatoeba = [] }: {
		title: string; language: string; uid: string | null; initial: LessonCard[]; count: number; pages: number; pool?: readonly LessonCard[]; seeAll: string;
		/** The Tatoeba playlist cards of the learner's language pair (one per level): they head the level tabs, after the Guided Lessons cards (`_buildDisplayList`). */
		tatoeba?: readonly LessonCard[];
	} = $props();
	const t = i18n.t;
	/** The tab ids are the app's labels: a level tab compares with the lesson's difficulty. */
	const TABS = ['All', 'Beginner', 'Intermediate', 'Advanced', 'Imported'] as const;
	type Tab = (typeof TABS)[number];

	let tab = $state<Tab>('All');
	// The first page comes from the Home, which keys this component by language: read once.
	// svelte-ignore state_referenced_locally
	let guided = $state<LessonCard[]>(initial);
	let imported = $state<LessonCard[]>([]);
	let importedLoaded = $state(false);
	let busy = $state(false);
	let nextPage = 1;

	const hasMore = $derived(tab !== 'Imported' && guided.length < count && nextPage <= pages);
	const shown = $derived.by(() => {
		if (tab === 'Imported') return dedupeSeries(imported);
		const rows = dedupeSeries(tab === 'All' ? guided : guided.filter((l) => l.difficulty.toLowerCase() === tab.toLowerCase()));
		// The generated Guided Lessons cards first, then the Tatoeba playlist of the level (not on All), then the rest.
		const generated = rows.filter((c) => c.owner === 'system_generated');
		const level = tab === 'All' ? [] : tatoeba.filter((c) => c.difficulty === tab.toLowerCase());
		return [...generated, ...level, ...rows.filter((c) => c.owner !== 'system_generated')];
	});
	const episodes = $derived([...guided, ...(pool ?? [])]);

	async function more(): Promise<void> {
		if (busy || !hasMore) return;
		busy = true;
		const n = nextPage++;
		try {
			const have = new Set(guided.map((c) => c.id));
			guided = [...guided, ...(await loadPage(language, 'guided', n)).filter((c) => !have.has(c.id))];
		} finally {
			busy = false;
		}
	}
	async function choose(next: Tab): Promise<void> {
		tab = next;
		if (next !== 'Imported' || importedLoaded || !uid) return;
		importedLoaded = true;
		busy = true;
		try {
			imported = ownCardsFromDocs(await (await getBackend()).listOwnLessons(uid, language), uid);
		} catch {
			imported = [];
		} finally {
			busy = false;
		}
	}
</script>

<section aria-labelledby="guided-h" data-testid="guided-courses">
	<div class="head">
		<h2 id="guided-h">{title}</h2>
		<a class="see-all" href={seeAll} data-testid="see-all-guided">{t('See all')}<span class="vh"> {title}</span></a>
	</div>
	<div class="tabs" role="tablist" aria-label={title}>
		{#each TABS as x (x)}
			<button type="button" role="tab" id={`guided-tab-${x}`} aria-selected={tab === x} aria-controls="guided-panel" tabindex={tab === x ? 0 : -1} onclick={() => void choose(x)} onkeydown={(e) => {
				const i = TABS.indexOf(x) + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0);
				if (i === TABS.indexOf(x) || i < 0 || i >= TABS.length) return;
				e.preventDefault();
				void choose(TABS[i]);
				document.getElementById(`guided-tab-${TABS[i]}`)?.focus();
			}} data-testid={`guided-tab-${x}`}>{t(x)}</button>
		{/each}
	</div>
	<div id="guided-panel" role="tabpanel" aria-labelledby={`guided-tab-${tab}`}>
		{#if shown.length > 0 || hasMore || busy}
			<ScrollRow items={shown} pool={episodes} {hasMore} {busy} onmore={more} label={title} testid="row-guided" />
		{:else}
			<p class="none" data-testid="guided-none">{t('No lessons here yet.')}</p>
		{/if}
	</div>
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
	.tabs {
		display: flex;
		gap: var(--space-2);
		margin-block-start: var(--space-3);
		overflow-x: auto;
		scrollbar-width: none;
	}
	.tabs button {
		flex: none;
		min-block-size: 2.5rem;
		padding-inline: var(--space-4);
		font: inherit;
		font-size: 0.9rem;
		font-weight: 600;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		cursor: pointer;
	}
	.tabs button:hover {
		border-color: var(--c-border-strong);
		background: var(--c-accent-soft);
	}
	.tabs button[aria-selected='true'] {
		background: var(--c-accent-grad, var(--c-accent));
		color: var(--c-accent-text);
		border-color: transparent;
		box-shadow: var(--c-glow);
	}
	.tabs button:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.none {
		margin: var(--space-3) 0 0;
		color: var(--c-muted);
	}
</style>
