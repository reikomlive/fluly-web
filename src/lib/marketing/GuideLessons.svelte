<script lang="ts">
	// On a language guide: four real lessons of that language and the link to all of them (data from the language layout).
	import { page } from '$app/state';
	import ArticlePractice from './ArticlePractice.svelte';
	import type { BlogLesson } from '$lib/server/content';
	type Guide = { name: string; href: string; count: number; lessons: BlogLesson[] } | null;
	const guide = $derived((page.data as { guideLessons?: Guide }).guideLessons ?? null);
	type Link = { href: string; label: string };
	type Links = { name: string; sameLanguage: Link[]; otherLanguages: Link[] } | null;
	const links = $derived((page.data as { guideLinks?: Links }).guideLinks ?? null);
</script>

{#if guide && guide.lessons.length}
	<div class="guide-lessons" data-testid="guide-lessons">
		<ArticlePractice lessons={guide.lessons} />
		<p class="all"><a href={guide.href} data-testid="guide-all-lessons">See all {guide.count} free {guide.name} lessons <span class="dir-arrow" aria-hidden="true">&rarr;</span></a></p>
	</div>
{/if}

{#if links}
	<nav class="guide-links" aria-label="More guides" data-testid="guide-links">
		<h2>More {links.name} guides</h2>
		<ul>
			{#each links.sameLanguage as l (l.href)}<li><a href={l.href}>{l.label}</a></li>{/each}
		</ul>
		<h2>Other languages</h2>
		<ul>
			{#each links.otherLanguages as l (l.href)}<li><a href={l.href}>{l.label}</a></li>{/each}
		</ul>
	</nav>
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
	.guide-links {
		max-width: 820px;
		margin: 0 auto 3rem;
		padding: 0 1.5rem;
	}
	.guide-links h2 {
		font-size: 1.15rem;
		margin: 1.5rem 0 0.75rem;
		color: var(--m-heading);
	}
	.guide-links ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.25rem;
	}
	.guide-links a {
		color: var(--m-accent-2);
		font-weight: 600;
	}
	.all a {
		color: var(--m-accent-2);
		font-weight: 700;
		font-size: 1.05rem;
	}
</style>
