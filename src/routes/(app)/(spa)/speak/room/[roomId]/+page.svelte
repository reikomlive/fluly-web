<script lang="ts">
	import { page } from '$app/state';
	import RoomView from '$lib/features/rooms/RoomView.svelte';
</script>

<svelte:head><title>Live room | Fluly</title><meta name="robots" content="noindex" /></svelte:head>
{#key page.params.roomId}
	<RoomView roomId={page.params.roomId ?? ''} />
{/key}
