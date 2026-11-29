<script lang="ts">
	// WebLoginLayout: marketing panel next to the sign-in options (stacked on narrow screens).
	import SignInOptions from '$lib/features/auth/SignInOptions.svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	const t = i18n.t;
	const features = [
		['Import Your Content', 'Learn from Netflix, YouTube, or your favorite books.'],
		['Instant Definitions', 'Tap any word for meaning without breaking your flow.'],
		['80+ African Languages', 'Plus 27 major global languages. Representation matters.'],
		['Smart Flashcards', 'Intelligent review system that adapts to your memory.']
	];
</script>

<svelte:head>
	<title>Sign in | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="split">
	<div class="panel">
		<p class="logo">Fluly</p>
		<h2>Don't study a language.<br />Absorb it.</h2>
		<p class="lead">Experience natural immersion just like you learned your first language. No boring drills, just flow.</p>
		<ul>
			{#each features as [title, body] (title)}
				<li><strong>{t(title)}</strong><span>{t(body)}</span></li>
			{/each}
		</ul>
	</div>
	<div class="form"><SignInOptions /></div>
</section>

<style>
	.split {
		display: grid;
		gap: var(--space-8);
		padding: var(--space-8) var(--space-4);
		max-inline-size: 64rem;
		margin-inline: auto;
	}
	@media (min-width: 900px) {
		.split {
			grid-template-columns: 1.1fr 1fr;
			align-items: center;
		}
	}
	h2 {
		font-size: clamp(1.75rem, 1.2rem + 2vw, 2.75rem);
	}
	.logo {
		font-weight: 800;
		font-size: 1.5rem;
		margin: 0;
	}
	.lead {
		color: var(--c-muted);
	}
	ul {
		list-style: none;
		padding: 0;
		display: grid;
		gap: var(--space-3);
	}
	li {
		display: grid;
	}
	li span {
		color: var(--c-muted);
	}
</style>
