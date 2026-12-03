<script lang="ts">
	import BlogIndexView from '$lib/marketing/BlogIndexView.svelte';
	let { data } = $props();
</script>

<BlogIndexView posts={data.posts} locale={data.locale} locales={data.locales} />
