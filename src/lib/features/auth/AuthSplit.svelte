<script lang="ts">
	// The wide-screen split of SignInOptionsScreen and LoginFormScreen: a brand panel (55%) beside the form (45%). Flutter switches at
	// a width of 900 (the email form also needs a height of 580); below that only the form shows. The panel is decorative copy, so it
	// is not a heading (the form owns the h1).
	import type { Snippet } from 'svelte';

	let { headline, sub, benefits = [], children }: { headline: string; sub: string; benefits?: string[]; children: Snippet } = $props();
</script>

<div class="split" data-testid="auth-split">
	<aside class="brand" data-testid="auth-brand">
		<p class="name">Fluly</p>
		<p class="headline" data-testid="auth-headline">{headline}</p>
		<p class="sub">{sub}</p>
		{#if benefits.length}
			<ul>
				{#each benefits as b (b)}
					<li><span class="tick" aria-hidden="true">&#10003;</span>{b}</li>
				{/each}
			</ul>
		{/if}
	</aside>
	<div class="form">{@render children()}</div>
</div>

<style>
	.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		padding: var(--space-8) var(--space-4);
	}
	.form {
		display: grid;
		grid-template-columns: minmax(0, 26rem);
		justify-content: center;
		min-inline-size: 0;
	}
	.brand {
		display: none;
	}
	@media (min-width: 900px) and (min-height: 580px) {
		.split {
			grid-template-columns: 55fr 45fr;
			padding: 0;
			min-block-size: min(46rem, calc(100dvh - 8rem));
		}
		.brand {
			display: flex;
			flex-direction: column;
			justify-content: center;
			gap: var(--space-3);
			padding: var(--space-8) 3.25rem;
			color: #fff;
			background:
				radial-gradient(circle at 1px 1px, rgb(255 255 255 / 0.06) 1.5px, transparent 0) 0 0 / 40px 40px,
				linear-gradient(135deg, #5533ff, #3b1fcc 55%, #1a3fcc);
		}
		:global(:root[data-theme='dark']) .brand {
			background:
				radial-gradient(circle at 1px 1px, rgb(255 255 255 / 0.06) 1.5px, transparent 0) 0 0 / 40px 40px,
				linear-gradient(135deg, #1a0a3d, #0d1b4d 55%, #0a2a2a);
		}
		.form {
			align-content: center;
			padding: var(--space-8) 2.5rem;
		}
	}
	.brand p {
		margin: 0;
	}
	.name {
		font-weight: 800;
		font-size: 1.25rem;
		opacity: 0.9;
	}
	.headline {
		font-size: clamp(2.25rem, 1.2rem + 2.4vw, 3.25rem);
		font-weight: 800;
		line-height: 1.1;
		letter-spacing: -0.04em;
	}
	.sub {
		font-size: 1rem;
		line-height: 1.6;
		color: rgb(255 255 255 / 0.88);
	}
	ul {
		list-style: none;
		padding: 0;
		margin: var(--space-4) 0 0;
		display: grid;
		gap: var(--space-3);
	}
	li {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		font-weight: 500;
		font-size: 0.875rem;
	}
	.tick {
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 1.75rem;
		block-size: 1.75rem;
		border-radius: 50%;
		background: rgb(255 255 255 / 0.15);
		font-size: 0.85rem;
	}
</style>
