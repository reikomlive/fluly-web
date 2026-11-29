<script lang="ts">
	import { page } from '$app/state';
	import RoomLanding from '$lib/features/rooms/RoomLanding.svelte';
</script>

<svelte:head><title>Join Language Room | Fluly</title><meta name="robots" content="noindex" /><meta property="og:title" content="Join Language Learning Room" /></svelte:head>
<RoomLanding roomId={page.params.roomId ?? null} />
