<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import AppTabs from '$lib/features/home/AppTabs.svelte';
	import HomeView from '$lib/features/home/HomeView.svelte';
	import DailyReminder from '$lib/features/streak/DailyReminder.svelte';

	// ?tab= URL state (Flutter's _webTabs): library is its own route here, the rest still lives in the Flutter app.
	const tab = $derived(page.url.searchParams.get('tab'));
	$effect(() => {
		if (tab === 'library') void goto('/library', { replaceState: true });
		else if (tab === 'review') void goto('/vocabulary', { replaceState: true });
		else if (tab === 'inbox') void goto('/inbox', { replaceState: true });
		else if (tab === 'practice') void goto('/practice', { replaceState: true });
		else if (tab === 'admin') void goto('/admin', { replaceState: true });
	});
</script>

<svelte:head>
	<title>Home | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<AppTabs current="home" />
{#if tab !== 'library' && tab !== 'review' && tab !== 'inbox' && tab !== 'practice' && tab !== 'admin'}
	<HomeView />
	<DailyReminder />
{/if}
