<script lang="ts">
	// The static SPA shell. Hosting rewrites browser-only parameterised paths (/profile/:userId, /profile-details/:userId,
	// /playlist/:type) to this prerendered page; the client router then resolves the real URL. Nothing to render here.
</script>

<svelte:head>
	<title>Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>
