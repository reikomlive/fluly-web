<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head>
	<title>{page.status} | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main id="main" tabindex="-1" class="err">
	<h1>{page.status === 404 ? 'Lesson not found' : 'Something went wrong'}</h1>
	<p>{page.error?.message}</p>
	<p><a href="/">Go to Fluly</a></p>
</main>

<style>
	.err {
		max-inline-size: var(--measure);
		margin-inline: auto;
		padding: var(--space-8) var(--space-4);
	}
</style>
