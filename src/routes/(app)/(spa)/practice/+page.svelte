<script lang="ts">
	import AppTabs from '$lib/features/home/AppTabs.svelte';
	import PracticeView from '$lib/features/practice/PracticeView.svelte';
</script>

<svelte:head><title>Practice | Fluly</title><meta name="robots" content="noindex" /></svelte:head>
<AppTabs current="practice" />
<PracticeView />
