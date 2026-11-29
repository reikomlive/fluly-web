<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import WordDuelView from '$lib/features/games/WordDuelView.svelte';

	// The game is addressed by the URL: /games/word-duel?session=<id>. Without one there is nothing to play: back to the hub.
	const id = $derived(page.url.searchParams.get('session'));
	$effect(() => {
		if (!id) void goto('/game-hub', { replaceState: true });
	});
</script>

<svelte:head><title>Word Duel | Fluly</title><meta name="robots" content="noindex" /></svelte:head>
{#if id}{#key id}<WordDuelView sessionId={id} />{/key}{/if}
