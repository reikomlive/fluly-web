<script lang="ts">
	import { page } from '$app/state';
	import OwnProfileView from '$lib/features/profile/OwnProfileView.svelte';
	import PublicProfileView from '$lib/features/profile/PublicProfileView.svelte';
	import { session } from '$lib/state/session.svelte';

	const userId = $derived(page.params.userId ?? '');
	// Flutter: your own id shows your profile, anyone else's shows the details view.
	const mine = $derived(session.status === 'signed-in' && session.user?.uid === userId);
</script>

<svelte:head><title>Profile | Fluly</title><meta name="robots" content="noindex" /></svelte:head>
{#if mine}<OwnProfileView />{:else}<PublicProfileView {userId} />{/if}
