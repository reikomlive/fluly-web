<script lang="ts">
	// The public lesson directory: every language with free lessons, linking to /lessons/<language> (and, for languages with
	// only a lesson or two, straight to the lessons). The crawlable bridge from the website to the app's lesson pages.
	import Seo from '$lib/marketing/Seo.svelte';
	let { data } = $props();
	const SITE = 'https://fluly.io';
	const title = `Free Language Lessons in ${data.languages.length + data.more.length} Languages`;
	const description = `${data.total.toLocaleString('en')} free language lessons with real videos, podcasts and stories: tap any word to translate it, follow the transcript and review with spaced repetition. Spanish, French, Japanese, Swahili, Yoruba and many more.`;
	const level = (l: string) => l[0].toUpperCase() + l.slice(1);
</script>

<Seo
	{title}
	{description}
	breadcrumbs={[{ name: 'Lessons', path: '/lessons' }]}
	jsonLd={[
		{
			'@type': 'CollectionPage',
			name: title,
			description,
			url: `${SITE}/lessons`,
			isPartOf: { '@id': `${SITE}/#website` },
			mainEntity: {
				'@type': 'ItemList',
				numberOfItems: data.languages.length,
				itemListElement: data.languages.map((l, i) => ({ '@type': 'ListItem', position: i + 1, name: `${l.name} lessons`, url: `${SITE}/lessons/${l.slug}` }))
			}
		}
	]}
/>

<main class="dir">
	<header class="hero">
		<div class="wrap">
			<p class="eyebrow">Lessons</p>
			<h1>{title}</h1>
			<p class="lead">
				{data.total.toLocaleString('en')} free lessons from real videos, podcasts and stories. Open one and start right away: every word is
				tap-to-translate, the transcript follows the audio, and the words you save come back in your review.
			</p>
		</div>
	</header>

	<section class="wrap" aria-labelledby="langs">
		<h2 id="langs">Choose a language</h2>
		<ul class="grid" role="list" data-testid="lesson-languages">
			{#each data.languages as l (l.slug)}
				<li>
					<a class="card" href="/lessons/{l.slug}">
						<span class="name">{l.name}</span>
						<span class="count">{l.count} lessons</span>
						<span class="levels">{l.levels.map((x) => level(x.level)).join(' · ')}</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>

	{#if data.more.length}
		<section class="wrap more" aria-labelledby="more">
			<h2 id="more">More languages</h2>
			<ul class="more-list" role="list">
				{#each data.more as m (m.name)}
					<li>
						<strong>{m.name}:</strong>
						{#each m.lessons as x, i (x.id)}{#if i > 0}, {/if}<a href="/lesson/{encodeURIComponent(x.id)}">{x.title}</a>{/each}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</main>

<style>
	.dir {
		color: var(--m-text);
		background: var(--m-bg);
		padding-block-end: 4rem;
	}
	.wrap {
		max-width: 1100px;
		margin: 0 auto;
		padding: 0 1.5rem;
	}
	.hero {
		padding: 8rem 0 3.5rem;
		text-align: center;
		background: linear-gradient(160deg, var(--m-bg-raised) 0%, var(--m-bg) 100%);
		border-bottom: 1px solid rgb(var(--m-ink) / 0.06);
		margin-block-end: 3rem;
	}
	.eyebrow {
		display: inline-block;
		margin: 0 0 1.25rem;
		padding: 0.35rem 1rem;
		color: var(--m-accent-2);
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		background: rgba(91, 82, 240, 0.12);
		border: 1px solid rgba(91, 82, 240, 0.22);
		border-radius: 999px;
	}
	h1 {
		max-width: 820px;
		margin: 0 auto 1.25rem;
		color: var(--m-heading);
		font-size: clamp(2rem, 5vw, 3rem);
		line-height: 1.1;
	}
	.lead {
		max-width: 680px;
		margin: 0 auto;
		color: var(--m-muted);
		font-size: 1.15rem;
		line-height: 1.7;
	}
	h2 {
		margin: 0 0 1.25rem;
		color: var(--m-heading);
		font-size: 1.5rem;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		gap: 1rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		display: grid;
		gap: 0.25rem;
		height: 100%;
		padding: 1.1rem 1.25rem;
		color: inherit;
		text-decoration: none;
		background: rgba(91, 82, 240, 0.06);
		border: 1px solid rgba(91, 82, 240, 0.18);
		border-radius: 14px;
		transition: background 0.2s ease,
			border-color 0.2s ease;
	}
	.card:hover {
		background: rgba(91, 82, 240, 0.12);
		border-color: rgba(91, 82, 240, 0.35);
	}
	.card:focus-visible,
	a:focus-visible {
		outline: 2px solid var(--color-brand-gold, #fcd34d);
		outline-offset: 2px;
	}
	.name {
		color: var(--m-heading);
		font-size: 1.15rem;
		font-weight: 700;
	}
	.count {
		color: var(--m-gold-text);
		font-weight: 600;
		font-size: 0.9rem;
	}
	.levels {
		color: var(--m-muted);
		font-size: 0.85rem;
	}
	.more {
		margin-block-start: 3rem;
	}
	.more-list {
		display: grid;
		gap: 0.6rem;
		margin: 0;
		padding: 0;
		color: var(--m-muted);
		list-style: none;
		line-height: 1.6;
	}
	.more-list strong {
		color: var(--m-text);
	}
	.more-list a {
		color: var(--m-accent-2);
	}
</style>
