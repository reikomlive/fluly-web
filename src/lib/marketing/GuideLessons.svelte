<script lang="ts">
	// On a language guide: four real lessons of that language and the link to all of them (data from the language layout).
	import { page } from '$app/state';
	import ArticlePractice from './ArticlePractice.svelte';
	import type { BlogLesson } from '$lib/server/content';
	type Guide = { name: string; href: string; count: number; lessons: BlogLesson[] } | null;
	const guide = $derived((page.data as { guideLessons?: Guide }).guideLessons ?? null);
</script>

{#if guide && guide.lessons.length}
	<div class="guide-lessons" data-testid="guide-lessons">
		<ArticlePractice lessons={guide.lessons} />
		<p class="all"><a href={guide.href} data-testid="guide-all-lessons">See all {guide.count} free {guide.name} lessons <span class="dir-arrow" aria-hidden="true">&rarr;</span></a></p>
	</div>
{/if}

<style>
	.guide-lessons {
		max-width: 820px;
		margin: 0 auto 3rem;
		padding: 0 1.5rem;
	}
	.all {
		margin: 1rem 0 0;
		text-align: center;
	}
	.all a {
		color: var(--color-highlight-purple, #a89dff);
		font-weight: 700;
		font-size: 1.05rem;
	}
</style>
