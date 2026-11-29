<script lang="ts">
	// Port of LoginFormScreen: sign in / create account with email. ?mode=register opens sign-up.
	import { page } from '$app/state';
	import { track } from '$lib/analytics/lite';
	import { session } from '$lib/state/session.svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';

	const t = i18n.t;
	let isLogin = $state(page.url.searchParams.get('mode') !== 'register');
	let name = $state('');
	let email = $state('');
	let password = $state('');
	let busy = $state(false);
	let error = $state('');
	let info = $state('');
	let unverified = $state(false);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = info = '';
		unverified = false;
		const backend = await session.start();
		if (isLogin) {
			const r = await backend.signInWithEmail(email.trim(), password);
			if (r === 'unverified') {
				error = t('Email not verified. Please check your inbox and verify your email first.');
				unverified = true;
			} else if (r === 'invalid') error = t('Invalid email or password.');
			else if (r === 'error') error = t('Sign in failed. Please try again.');
		} else {
			track('registrationStarted');
			const r = await backend.registerWithEmail(email.trim(), password, name.trim());
			if (r === 'ok') {
				track('registrationCompleted');
				info = `Account created! We've sent a verification email to ${email.trim()}. Please check your inbox and verify your email before signing in.`;
				isLogin = true;
			} else if (r === 'email-in-use') error = t('This email is already in use. Please sign in instead.');
			else if (r === 'weak-password') error = t('The password provided is too weak.');
			else if (r === 'invalid-email') error = t('The email address is invalid.');
			else error = t('Registration failed.');
		}
		busy = false;
	}

	async function resend() {
		busy = true;
		const backend = await session.start();
		const r = await backend.resendVerification(email.trim(), password);
		busy = false;
		if (r === 'sent') info = t('Verification email resent! Check your spam folder.');
	}

	async function forgot() {
		if (!email.trim()) {
			error = t('Please enter your email first.');
			return;
		}
		const backend = await session.start();
		if (await backend.resetPassword(email.trim())) info = `Password reset link sent to ${email.trim()}.`;
	}
</script>

<svelte:head>
	<title>{isLogin ? 'Sign in' : 'Create account'} | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="page">
	<form onsubmit={submit} aria-labelledby="h">
		<h1 id="h">{isLogin ? t('Sign in') : t('Create account')}</h1>
		{#if !isLogin}
			<label>{t('Name')}<input autocomplete="name" required bind:value={name} data-testid="name" /></label>
		{/if}
		<label>{t('Email')}<input type="email" autocomplete="email" required bind:value={email} data-testid="email" /></label>
		<label>{t('Password')}
			<input type="password" autocomplete={isLogin ? 'current-password' : 'new-password'} required minlength="6" bind:value={password} data-testid="password" />
		</label>
		<Button type="submit" variant="primary" disabled={busy} data-testid="submit">{isLogin ? t('Sign In') : t('Create Account')}</Button>
		{#if error}<p role="alert" class="err" data-testid="error">{error}</p>{/if}
		{#if info}<p role="status" data-testid="info">{info}</p>{/if}
		{#if unverified}<Button onclick={resend} disabled={busy} data-testid="resend">{t('Resend verification email')}</Button>{/if}
		{#if isLogin}<Button variant="quiet" onclick={forgot}>{t('Forgot password?')}</Button>{/if}
		<p class="switch">
			{isLogin ? t("Don't have an account?") : t('Already have an account?')}
			<button type="button" class="link" onclick={() => (isLogin = !isLogin)} data-testid="toggle">{isLogin ? t('Sign up') : t('Sign in')}</button>
		</p>
	</form>
</section>

<style>
	.page {
		display: grid;
		place-items: center;
		padding: var(--space-8) var(--space-4);
	}
	form {
		display: grid;
		gap: var(--space-3);
		inline-size: min(26rem, 100%);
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
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.err {
		color: var(--c-error);
	}
	.link {
		font: inherit;
		color: var(--c-accent);
		background: none;
		border: 0;
		cursor: pointer;
		text-decoration: underline;
		min-block-size: 2.75rem;
	}
	h1 {
		margin: 0;
	}
</style>
