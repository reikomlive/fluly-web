<script lang="ts">
	import AppTabs from '$lib/features/home/AppTabs.svelte';
	import LibraryView from '$lib/features/home/LibraryView.svelte';
</script>

<svelte:head>
	<title>Library | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<AppTabs current="library" />
<LibraryView />
