<script lang="ts">
	import AppTabs from '$lib/features/home/AppTabs.svelte';
	import RoomsView from '$lib/features/rooms/RoomsView.svelte';
</script>

<svelte:head><title>Speak | Fluly</title><meta name="robots" content="noindex" /></svelte:head>
<AppTabs current="speak" />
<RoomsView />
