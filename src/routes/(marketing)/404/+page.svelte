<script lang="ts">
	// Prerendered to /404.html: Firebase Hosting serves it, with status 404, for any path that has no file and no rewrite
	// (a mistyped URL, an old Astro page, a missing lesson data file). English only, like the other marketing pages.
	// Not in the sitemap, and noindex: the same page is also reachable at /404 (cleanUrls), where it answers 200.
</script>

<svelte:head>
	<title>Page not found | Fluly</title>
	<meta name="robots" content="noindex" />
	<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
</svelte:head>

<section class="nf">
	<div class="container">
		<h1>Page not found</h1>
		<p>We could not find the page you were looking for. It may have moved, or the address may be mistyped.</p>
		<p class="actions">
			<a class="btn btn-primary" href="/">Go to Fluly</a>
			<a class="btn" href="/home/browse">Browse lessons</a>
		</p>
	</div>
</section>

<style>
	.nf {
		padding-block: 6rem;
		text-align: center;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
		justify-content: center;
		margin-block-start: 1.5rem;
	}
</style>
