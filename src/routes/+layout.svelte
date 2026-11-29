<script lang="ts">
	import type { Snippet } from 'svelte';
	import '$lib/styles/skip.css';

	let { children }: { children: Snippet } = $props();
</script>

<a class="skip-link" href="#main">Skip to content</a>
{@render children()}
