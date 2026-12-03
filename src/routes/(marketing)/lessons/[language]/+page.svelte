<script lang="ts">
	// Every free lesson in one language, by level: plain links to the prerendered /lesson/<id> pages, so search engines and AI
	// crawlers reach each lesson from the website, and a learner can pick one by level, kind and length.
	import Seo from '$lib/marketing/Seo.svelte';
	let { data } = $props();
	const SITE = 'https://fluly.io';
	const LEVELS: Record<string, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
	const KIND: Record<string, string> = { video: 'Video', audio: 'Audio', text: 'Reading' };
	const levelName = (l: string) => LEVELS[l] ?? l;
	const title = $derived(`Free ${data.name} Lessons: ${data.lessons.length} Videos, Podcasts and Stories`);
	const kinds = $derived(
		(['video', 'audio', 'text'] as const)
			.map((k) => [k, data.lessons.filter((x) => x.kind === k).length] as const)
			.filter(([, n]) => n > 0)
			.map(([k, n]) => `${n} ${k === 'text' ? 'reading' : k}`)
			.join(', ')
	);
	const description = $derived(
		`Learn ${data.name} with ${data.lessons.length} free lessons (${kinds}) from ${data.levels.map((l) => levelName(l.level).toLowerCase()).join(' to ')}. Tap any word to translate it, follow the transcript and review new words with spaced repetition.`
	);
	const groups = $derived(data.levels.map((l) => ({ ...l, lessons: data.lessons.filter((x) => x.difficulty === l.level) })));
</script>

<Seo
	{title}
	{description}
	breadcrumbs={[
		{ name: 'Lessons', path: '/lessons' },
		{ name: `${data.name} lessons`, path: `/lessons/${data.slug}` }
	]}
	jsonLd={[
		{
			'@type': 'CollectionPage',
			name: title,
			description,
			url: `${SITE}/lessons/${data.slug}`,
			inLanguage: 'en',
			about: { '@type': 'Language', name: data.name },
			isPartOf: { '@id': `${SITE}/#website` },
			mainEntity: {
				'@type': 'ItemList',
				numberOfItems: data.lessons.length,
				itemListElement: data.lessons.slice(0, 100).map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.title, url: `${SITE}/lesson/${encodeURIComponent(x.id)}` }))
			}
		}
	]}
/>

<main class="dir">
	<header class="hero">
		<div class="wrap">
			<nav class="crumbs" aria-label="Breadcrumb"><a href="/lessons">Lessons</a> <span aria-hidden="true">/</span> <span aria-current="page">{data.name}</span></nav>
			<h1>Free {data.name} lessons</h1>
			<p class="lead">
				{data.lessons.length} lessons to learn {data.name} from real content ({kinds}). Every word is tap-to-translate, the transcript follows
				the audio, and the words you save come back in your review.
			</p>
			<p class="links">
				<a class="primary" href="/lesson/{encodeURIComponent(data.lessons[0].id)}" data-testid="dir-start">Start with “{data.lessons[0].title}”</a>
				{#if data.guide}<a href={data.guide}>How to learn {data.name} by immersion</a>{/if}
				{#if data.group}<a href={data.group}>Practise {data.name} on WhatsApp</a>{/if}
			</p>
			<nav class="jump" aria-label="Levels">
				{#each groups as g (g.level)}<a href="#{g.level}">{levelName(g.level)} <span>{g.count}</span></a>{/each}
			</nav>
		</div>
	</header>

	{#each groups as g (g.level)}
		<section class="wrap level" id={g.level} aria-labelledby="h-{g.level}">
			<h2 id="h-{g.level}">{levelName(g.level)} {data.name} lessons <span>({g.count})</span></h2>
			<ul class="list" role="list" data-testid="dir-{g.level}">
				{#each g.lessons as x (x.id)}
					<li>
						<a href="/lesson/{encodeURIComponent(x.id)}">{x.title}</a>
						<span class="meta">{KIND[x.kind]}{#if x.minutes} · {x.minutes} min{/if}{#if x.level !== levelName(g.level)} · {x.level}{/if}{#if x.series} · {x.series}{/if}</span>
					</li>
				{/each}
			</ul>
		</section>
	{/each}

	<p class="wrap back"><a href="/lessons">All languages</a></p>
</main>

<style>
	.dir {
		color: #e5e7eb;
		background: var(--color-deep-indigo, #1e1b4b);
		padding-block-end: 4rem;
	}
	.wrap {
		max-width: 960px;
		margin: 0 auto;
		padding: 0 1.5rem;
	}
	.hero {
		padding: 7.5rem 0 2.5rem;
		background: linear-gradient(160deg, #2d2a6e 0%, #1e1b4b 100%);
		border-bottom: 1px solid rgba(255, 255, 255, 0.06);
		margin-block-end: 2rem;
	}
	.crumbs {
		margin-block-end: 1rem;
		color: #94a3b8;
		font-size: 0.9rem;
	}
	.crumbs a {
		color: var(--color-highlight-purple, #a89dff);
	}
	h1 {
		margin: 0 0 1rem;
		color: #fff;
		font-size: clamp(2rem, 5vw, 2.75rem);
		line-height: 1.1;
	}
	.lead {
		max-width: 680px;
		margin: 0 0 1.5rem;
		color: #94a3b8;
		font-size: 1.1rem;
		line-height: 1.7;
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem 1.25rem;
		align-items: center;
		margin: 0 0 1.5rem;
	}
	.links a {
		color: var(--color-highlight-purple, #a89dff);
		font-weight: 600;
	}
	.links .primary {
		padding: 0.6rem 1.1rem;
		color: #fff;
		text-decoration: none;
		background: var(--color-light-purple, #7c6fff);
		border-radius: 999px;
	}
	.jump {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.jump a {
		padding: 0.35rem 0.85rem;
		color: #e2e8f0;
		font-size: 0.9rem;
		text-decoration: none;
		border: 1px solid rgba(255, 255, 255, 0.16);
		border-radius: 999px;
	}
	.jump span {
		color: var(--color-accent-gold, #fcd34d);
	}
	.level {
		margin-block-end: 2.5rem;
	}
	h2 {
		margin: 0 0 1rem;
		color: #fff;
		font-size: 1.35rem;
	}
	h2 span {
		color: #94a3b8;
		font-weight: 500;
	}
	.list {
		display: grid;
		gap: 0.15rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.list li {
		display: flex;
		flex-wrap: wrap;
		gap: 0.15rem 0.75rem;
		align-items: baseline;
		padding: 0.55rem 0;
		border-bottom: 1px solid rgba(255, 255, 255, 0.06);
	}
	.list a {
		color: #e5e7eb;
		font-weight: 600;
		text-decoration: none;
	}
	.list a:hover {
		color: #fff;
		text-decoration: underline;
	}
	.meta {
		color: #94a3b8;
		font-size: 0.85rem;
	}
	a:focus-visible {
		outline: 2px solid var(--color-brand-gold, #fcd34d);
		outline-offset: 2px;
	}
	.back a {
		color: var(--color-highlight-purple, #a89dff);
		font-weight: 600;
	}
</style>
