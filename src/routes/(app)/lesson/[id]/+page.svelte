<script lang="ts">
	import { PUBLIC_SITE_ORIGIN } from '$env/static/public';
	import LessonArticle from '$lib/features/reader/LessonArticle.svelte';
	import { onMount } from 'svelte';
	import { hasResumeFor, loadReaderOnDemand } from '$lib/features/reader/lazy-reader';
	import { readSignedInHint } from '$lib/state/hint';

	let { data } = $props();
	const view = $derived(data.lesson);
	let active = $state(-1);
	let Reader = $state<typeof import('$lib/features/reader/LessonReader.svelte').default | null>(null);
	onMount(() =>
		// First interaction or Play loads the reader. Signed-in returners (hint) and lessons with a saved position also load it on idle.
		loadReaderOnDemand(
			() => void import('$lib/features/reader/LessonReader.svelte').then((m) => (Reader = m.default)),
			readSignedInHint() || hasResumeFor(view.id) ? 1500 : null
		)
	);
	const origin = PUBLIC_SITE_ORIGIN || 'https://fluly.io';
	const canonical = $derived(`${origin}/lesson/${encodeURIComponent(view.id)}`);
	const title = $derived(`${view.title} | Fluly`);
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={view.description} />
	<link rel="canonical" href={canonical} />
	<meta property="og:type" content="article" />
	<meta property="og:site_name" content="Fluly" />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={view.description} />
	<meta property="og:url" content={canonical} />
	<meta property="og:image" content={view.imageUrl ?? `${origin}/images/fluly_home_lessons.webp`} />
	<meta name="twitter:card" content="summary_large_image" />
	<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
</svelte:head>

{#key view.id}
	<LessonArticle {view} activeIndex={active} />
	{#if Reader}<Reader {view} onActive={(i: number) => (active = i)} />{/if}
{/key}
