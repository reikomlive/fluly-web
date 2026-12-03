<script lang="ts">
	import BlogPostView from '$lib/marketing/BlogPostView.svelte';
	let { data } = $props();
</script>

<BlogPostView post={data.post} />
