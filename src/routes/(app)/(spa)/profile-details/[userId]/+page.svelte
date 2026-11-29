<script lang="ts">
	import { page } from '$app/state';
	import PublicProfileView from '$lib/features/profile/PublicProfileView.svelte';
</script>

<svelte:head><title>Profile | Fluly</title><meta name="robots" content="noindex" /></svelte:head>
<PublicProfileView userId={page.params.userId ?? ''} />
