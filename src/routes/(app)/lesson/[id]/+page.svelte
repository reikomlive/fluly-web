<script lang="ts">
	// Bundled lessons arrive with their data (prerendered HTML, or the static JSON on in-app navigation). Other ids are read
	// from Firestore in the browser: loading, then the lesson, "not found" or an outage. Those three states are noindex.
	import { invalidateAll } from '$app/navigation';
	import LessonPage from '$lib/features/reader/LessonPage.svelte';
	import type { RemoteLesson } from '$lib/features/reader/public-lesson';

	let { data } = $props();
	const missing = () => import('$lib/features/reader/LessonMissing.svelte');

	let remote = $state<RemoteLesson | null>(null);
	$effect(() => {
		const p = data.remote;
		remote = null;
		p?.then((r) => {
			if (data.remote === p) remote = r;
		});
	});
	// The missing state sets its own head (LessonMissing); loading and outage are set here.
	const stateHead = $derived(!data.lesson && (remote === null || remote.status === 'down'));
</script>

<svelte:head>
	{#if stateHead}
		<title>{remote?.status === 'down' ? 'Lessons unavailable | Fluly' : 'Fluly'}</title>
		<meta name="robots" content="noindex" />
	{/if}
</svelte:head>

{#snippet loading()}
	<section class="lesson-state" aria-busy="true" data-testid="lesson-loading">
		<p role="status">Loading lesson...</p>
	</section>
{/snippet}

{#if data.lesson}
	<LessonPage view={data.lesson} />
{:else if data.remote}
	{#await data.remote}
		{@render loading()}
	{:then r}
		{#if r.status === 'found'}
			<LessonPage view={r.lesson} indexable={r.indexable} />
		{:else if r.status === 'missing'}
			{#await missing() then M}<M.default id={data.id} />{/await}
		{:else}
			<section class="lesson-state" role="alert" data-testid="lesson-down">
				<h1>Something went wrong</h1>
				<p>Lessons are temporarily unavailable. Please try again.</p>
				<p><button type="button" class="retry" onclick={() => invalidateAll()} data-testid="lesson-retry">Try again</button></p>
			</section>
		{/if}
	{/await}
{:else}
	{@render loading()}
{/if}

<style>
	.lesson-state {
		max-inline-size: var(--measure);
		margin-inline: auto;
		padding: var(--space-8) var(--space-4);
	}
	.retry {
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		font: inherit;
	}
</style>
