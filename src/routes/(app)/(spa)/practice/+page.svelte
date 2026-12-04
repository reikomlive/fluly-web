<script lang="ts">
	import { page } from '$app/state';
	import MyPracticeView from '$lib/features/practice/MyPracticeView.svelte';
	import PracticeView from '$lib/features/practice/PracticeView.svelte';
</script>

<svelte:head><title>Practice | Fluly</title><meta name="robots" content="noindex" /></svelte:head>
{#if page.url.searchParams.get('mine') === 'voice'}<MyPracticeView />{:else}<PracticeView />{/if}
