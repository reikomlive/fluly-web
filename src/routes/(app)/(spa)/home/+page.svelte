<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import HomeView from '$lib/features/home/HomeView.svelte';
	import DailyReminder from '$lib/features/streak/DailyReminder.svelte';
	import { session } from '$lib/state/session.svelte';

	// ?tab= URL state (Flutter's _webTabs): library is its own route here, the rest still lives in the Flutter app.
	const tab = $derived(page.url.searchParams.get('tab'));
	$effect(() => {
		if (tab === 'library') void goto('/library', { replaceState: true });
		else if (tab === 'review') void goto('/vocabulary', { replaceState: true });
		else if (tab === 'inbox') void goto('/inbox', { replaceState: true });
		else if (tab === 'practice') void goto('/practice', { replaceState: true });
		else if (tab === 'admin') void goto('/admin', { replaceState: true });
	});

	// Push opt-in (PushOptInService.onHomeOpened): its code is fetched only for a signed-in person on the home.
	let PushPrompt = $state<typeof import('$lib/features/push/PushPrompt.svelte').default | null>(null);
	$effect(() => {
		if (session.status === 'signed-in' && !PushPrompt) void import('$lib/features/push/PushPrompt.svelte').then((m) => (PushPrompt = m.default));
	});
</script>

<svelte:head>
	<title>Home | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if tab !== 'library' && tab !== 'review' && tab !== 'inbox' && tab !== 'practice' && tab !== 'admin'}
	<HomeView />
	<DailyReminder />
{/if}
{#if PushPrompt && session.status === 'signed-in'}
	<PushPrompt />
{/if}
