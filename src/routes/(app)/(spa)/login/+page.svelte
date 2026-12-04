<script lang="ts">
	import AuthSplit from '$lib/features/auth/AuthSplit.svelte';
	import SignInOptions from '$lib/features/auth/SignInOptions.svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	const t = i18n.t;
</script>

<svelte:head>
	<title>Sign in | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<AuthSplit headline={t('Welcome back')} sub={t('Pick up right where you left off.')}><SignInOptions /></AuthSplit>
