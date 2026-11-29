<script lang="ts">
	import SignInOptions from '$lib/features/auth/SignInOptions.svelte';
</script>

<svelte:head>
	<title>Sign in | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="page"><SignInOptions /></section>

<style>
	.page {
		display: grid;
		place-items: center;
		padding: var(--space-8) var(--space-4);
	}
</style>
