<script lang="ts">
	import AppTabs from '$lib/features/home/AppTabs.svelte';
	import InboxView from '$lib/features/inbox/InboxView.svelte';
</script>

<svelte:head><title>Inbox | Fluly</title><meta name="robots" content="noindex" /></svelte:head>
<AppTabs current="inbox" />
<InboxView />
