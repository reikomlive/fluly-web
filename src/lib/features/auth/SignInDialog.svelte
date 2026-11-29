<script lang="ts">
	import { onMount } from 'svelte';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { appleSignInEnabled } from './apple';

	let { onclose }: { onclose: () => void } = $props();
	const t = i18n.t;
	let dialog: HTMLDialogElement;
	let email = $state('');
	let password = $state('');
	let busy = $state(false);
	let message = $state('');

	onMount(() => {
		dialog.showModal();
		// Load the Auth SDK now, so the popup can open in the task of the tap (a slow download there gets the popup blocked).
		void getBackend().then((b) => b.warmUp?.());
	});

	// Closing happens in place: the lesson page, scroll position and playback are never navigated away from.
	$effect(() => {
		if (session.status === 'signed-in') dialog.close();
	});

	async function google() {
		busy = true;
		message = '';
		const r = await (await getBackend()).signInWithGoogle();
		busy = false;
		if (r === 'blocked') message = t('The sign-in window was blocked. Allow pop-ups for this site, then tap the button again.');
		else if (r === 'error') message = t('Sign in failed. Please try again.');
	}

	async function apple() {
		busy = true;
		message = '';
		const r = await (await getBackend()).signInWithApple();
		busy = false;
		if (r === 'blocked') message = t('The sign-in window was blocked. Allow pop-ups for this site, then tap the button again.');
		else if (r === 'error') message = t('Apple Sign In Failed');
	}

	async function withEmail(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		message = '';
		const r = await (await getBackend()).signInWithEmail(email.trim(), password);
		busy = false;
		if (r === 'unverified')
			message = t('Email not verified. Please check your inbox and verify your email first.');
		else if (r === 'invalid') message = t('Invalid email or password.');
		else if (r === 'error') message = t('Sign in failed. Please try again.');
	}
</script>

<dialog bind:this={dialog} class="dlg" aria-labelledby="signin-title" onclose={onclose} data-testid="signin-dialog">
	<h2 id="signin-title">{t('Sign in')}</h2>
	<Button variant="primary" onclick={google} disabled={busy} data-testid="google">{t('Continue with Google')}</Button>
	{#if appleSignInEnabled()}<Button onclick={apple} disabled={busy} data-testid="apple">{t('Continue with Apple')}</Button>{/if}
	<form onsubmit={withEmail}>
		<label>{t('Email')}<input type="email" autocomplete="email" required bind:value={email} /></label>
		<label>{t('Password')}<input type="password" autocomplete="current-password" required bind:value={password} /></label>
		<Button type="submit" disabled={busy} data-testid="email-submit">{t('Sign in')}</Button>
	</form>
	{#if message}<p role="alert" class="err" data-testid="signin-error">{message}</p>{/if}
	<Button variant="quiet" onclick={() => dialog.close()}>{t('Cancel')}</Button>
</dialog>

<style>
	.dlg {
		max-inline-size: 24rem;
		inline-size: calc(100% - 2rem);
		padding: var(--space-6);
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	form {
		display: grid;
		gap: var(--space-3);
		margin-block: var(--space-4);
	}
	label {
		display: grid;
		gap: var(--space-1);
	}
	input {
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-bg);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.err {
		color: var(--c-error);
	}
</style>
