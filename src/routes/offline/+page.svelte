<svelte:head>
	<title>You are offline | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main id="main" tabindex="-1">
	<h1>You are offline</h1>
	<p>This page is not saved on your device yet. Lessons you opened before are available offline. Reconnect to open anything new.</p>
	<!-- a plain link to the same address: reloading is a navigation, which the browser retries on the network -->
	<a class="retry" href="/offline" data-sveltekit-reload>Try again</a>
</main>

<style>
	:global(body) {
		margin: 0;
		min-block-size: 100vh;
		display: grid;
		place-items: center;
		padding: 1rem;
		background: #fff;
		color: #1b1b1f;
		font: 16px/1.5 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
	}
	main {
		max-inline-size: 28rem;
		text-align: center;
	}
	h1 {
		margin: 0 0 0.5rem;
		font-size: 1.5rem;
	}
	p {
		margin: 0 0 1.25rem;
		color: #5b5b66;
	}
	.retry {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.75rem;
		padding: 0 1.25rem;
		font-weight: 700;
		color: #fff;
		text-decoration: none;
		background: #6d28d9;
		border-radius: 0.5rem;
	}
	@media (prefers-color-scheme: dark) {
		:global(body) {
			background: #121214;
			color: #f2f2f5;
		}
		p {
			color: #a9a9b5;
		}
		.retry {
			color: #121214;
			background: #a78bfa;
		}
	}
</style>
