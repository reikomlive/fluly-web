<script lang="ts">
	// Errors the lesson route can still raise (in dev, or while prerendering). A missing lesson in the browser is shown by
	// +page.svelte itself, with the same component.
	import { page } from '$app/state';
	import LessonMissing from '$lib/features/reader/LessonMissing.svelte';
</script>

<svelte:head>
	{#if page.status !== 404}
		<title>{page.status} | Fluly</title>
		<meta name="robots" content="noindex" />
	{/if}
</svelte:head>

{#if page.status === 404}
	<LessonMissing id={page.params.id ?? ''} message={page.error?.message} />
{:else}
	<section class="err">
		<h1>Something went wrong</h1>
		<p>{page.error?.message}</p>
		<p><a href="/" data-sveltekit-reload>Go to Fluly</a></p>
	</section>
{/if}

<style>
	.err {
		max-inline-size: var(--measure);
		margin-inline: auto;
		padding: var(--space-8) var(--space-4);
	}
</style>
