<script lang="ts">
	// The static SPA shell. Hosting rewrites browser-rendered parameterised paths (/profile/:userId, /profile-details/:userId,
	// /playlist/:type, /quiz, /speak/room, /r, and /lesson/:id when the id is not a bundled, prerendered lesson) to this page;
	// the client router then resolves the real URL. Nothing to render here.
</script>

<svelte:head>
	<title>Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>
