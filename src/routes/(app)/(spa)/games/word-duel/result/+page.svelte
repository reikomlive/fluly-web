<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import WordDuelResultView from '$lib/features/games/WordDuelResultView.svelte';

	const id = $derived(page.url.searchParams.get('session'));
	$effect(() => {
		if (!id) void goto('/game-hub', { replaceState: true });
	});
</script>

<svelte:head><title>Word Duel results | Fluly</title><meta name="robots" content="noindex" /></svelte:head>
{#if id}<WordDuelResultView sessionId={id} />{/if}
