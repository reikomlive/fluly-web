<script lang="ts">
	// Port of SignInOptionsScreen (web): Google, email, and the way into onboarding.
	// Apple sign-in needs an Apple Services ID: the button only exists when PUBLIC_APPLE_SIGN_IN=true (plan decision D4).
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { session } from '$lib/state/session.svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { appleSignInEnabled } from './apple';

	const t = i18n.t;
	let busy = $state(false);
	let message = $state('');

	// Load the Auth SDK now, so the popup can open in the task of the tap (a slow download there gets the popup blocked).
	onMount(() => void session.start().then((b) => b.warmUp?.()));

	// ?room= and ?next= survive the hop to the email form.
	const carry = $derived(page.url.search);

	async function google() {
		busy = true;
		message = '';
		const backend = await session.start();
		const r = await backend.signInWithGoogle();
		busy = false;
		if (r === 'blocked') message = t('The sign-in window was blocked. Allow pop-ups for this site, then tap the button again.');
		else if (r === 'error') message = t('Sign in failed. Please try again.');
	}

	async function apple() {
		busy = true;
		message = '';
		const backend = await session.start();
		const r = await backend.signInWithApple();
		busy = false;
		if (r === 'blocked') message = t('The sign-in window was blocked. Allow pop-ups for this site, then tap the button again.');
		else if (r === 'error') message = t('Apple Sign In Failed');
	}
</script>

<div class="options">
	<h1>{t('Welcome back')}</h1>
	<p class="sub">{t('Continue your language journey.')}</p>
	<Button variant="primary" onclick={google} disabled={busy} data-testid="google">{t('Continue with Google')}</Button>
	{#if appleSignInEnabled()}<Button onclick={apple} disabled={busy} data-testid="apple">{t('Continue with Apple')}</Button>{/if}
	<a class="btn-link" href={`/login/email${carry}`} data-testid="email-option">{t('Continue with Email')}</a>
	{#if message}<p role="alert" class="err">{message}</p>{/if}
	<p class="new">{t('New to Fluly?')}</p>
	<a class="btn-link quiet" href={`/onboarding${carry}`} data-testid="get-started">{t('Get started')}</a>
</div>

<style>
	.options {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 26rem;
	}
	h1 {
		margin: 0;
	}
	.sub,
	.new {
		margin: 0;
		color: var(--c-muted);
	}
	.btn-link {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		font-weight: 600;
		color: var(--c-text);
		text-decoration: none;
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		background: var(--c-surface);
	}
	.quiet {
		background: transparent;
	}
	.err {
		color: var(--c-error);
	}
</style>
