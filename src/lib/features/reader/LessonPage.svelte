<script lang="ts">
	// One lesson: head metadata, the article (text in the HTML for prerendered lessons) and the lazily loaded reader.
	// Used for bundled lessons and for lessons read from Firestore in the browser.
	import { PUBLIC_SITE_ORIGIN } from '$env/static/public';
	import { onMount } from 'svelte';
	import type { LessonView } from '$lib/domain/lesson-view';
	import LessonArticle from './LessonArticle.svelte';
	import { hasResumeFor, loadReaderOnDemand } from './lazy-reader';
	import { readSignedInHint } from '$lib/state/hint';

	// `indexable` is false for a private lesson that someone shared by link: no canonical, and noindex.
	let { view: base, indexable = true }: { view: LessonView; indexable?: boolean } = $props();
	// Timed sentences built in the browser from a subtitle file replace the server-rendered text (the lesson had no transcript).
	let timed = $state.raw<{ id: string; chunks: string[]; starts: number[]; ends: number[] } | null>(null);
	const view = $derived(timed && timed.id === base.id ? { ...base, chunks: timed.chunks, starts: timed.starts, ends: timed.ends } : base);
	let active = $state(-1);
	let Reader = $state<typeof import('./LessonReader.svelte').default | null>(null);
	const startDelay = (q: URLSearchParams, id: string): number | null =>
		q.has('speak') || q.has('play') ? 0 : q.has('list') || readSignedInHint() || hasResumeFor(id) ? 1500 : null;
	onMount(() =>
		// First interaction or Play loads the reader. Signed-in returners (hint) and lessons with a saved position also load it on idle.
		loadReaderOnDemand(
			() => void import('./LessonReader.svelte').then((m) => (Reader = m.default)),
			startDelay(new URLSearchParams(location.search), view.id)
		)
	);
	const origin = PUBLIC_SITE_ORIGIN || 'https://fluly.io';
	// A lesson with no text at all is a thin page: noindex too.
	const index = $derived(indexable && view.chunks.length > 0);
	const canonical = $derived(`${origin}/lesson/${encodeURIComponent(view.id)}`);
	const title = $derived(`${view.seo?.title ?? view.title} | Fluly`);
	const description = $derived(view.seo?.description ?? view.description);
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	{#if index}<link rel="canonical" href={canonical} />{:else}<meta name="robots" content="noindex" />{/if}
	<meta property="og:type" content="article" />
	<meta property="og:site_name" content="Fluly" />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:url" content={canonical} />
	<meta property="og:image" content={view.imageUrl ?? `${origin}/images/fluly_home_lessons.webp`} />
	<meta name="twitter:card" content="summary_large_image" />
	<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
	{#if index && view.seo}{@html `<script type="application/ld+json">${view.seo.jsonLd}</` + `script>`}{/if}
</svelte:head>

{#key base.id}
	<LessonArticle {view} activeIndex={active} />
	{#if Reader}<Reader {view} onActive={(i: number) => (active = i)} onTimed={(t: { chunks: string[]; starts: number[]; ends: number[] }) => (timed = { id: base.id, ...t })} />{/if}
{/key}
