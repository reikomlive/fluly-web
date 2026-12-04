<script lang="ts">
	// Port of LoginFormScreen: sign in / create account with email. ?mode=register opens sign-up.
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { track } from '$lib/analytics/lite';
	import { session } from '$lib/state/session.svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import AuthSplit from '$lib/features/auth/AuthSplit.svelte';

	const t = i18n.t;
	let isLogin = $state(page.url.searchParams.get('mode') !== 'register');
	let name = $state('');
	let email = $state('');
	let password = $state('');
	let busy = $state(false);
	let error = $state('');
	let info = $state('');
	let unverified = $state(false);
	/** Flutter's SIGN UP snackbar action: shown when sign-in failed because the account may not exist. */
	let offerSignUp = $state(false);
	let showPassword = $state(false);
	let pwInput: HTMLInputElement | undefined;
	let resetOpen = $state(false);
	let resetEmail = $state('');
	let resetBusy = $state(false);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = info = '';
		unverified = false;
		offerSignUp = false;
		const backend = await session.start();
		if (isLogin) {
			const r = await backend.signInWithEmail(email.trim(), password);
			if (r === 'unverified') {
				error = t('Email not verified. Please check your inbox and verify your email first.');
				unverified = true;
			} else if (r === 'no-account') {
				error = t('No account was found for this email. Choose Sign up to create a new account and start onboarding.');
				offerSignUp = true;
			} else if (r === 'invalid') {
				error = t('Invalid email or password. If you deleted this account, choose Sign up to create it again and start onboarding.');
				offerSignUp = true;
			} else if (r === 'invalid-email') error = t('The email address is invalid.');
			else if (r === 'disabled') error = t('This user account has been disabled.');
			else if (r === 'too-many-requests') error = t('Too many attempts. Try again later.');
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

	/** Flutter's visibility icon. Switching the input type can move the caret in some browsers, so the selection is put back. */
	async function togglePassword() {
		const start = pwInput?.selectionStart ?? null;
		const end = pwInput?.selectionEnd ?? null;
		showPassword = !showPassword;
		await tick();
		if (pwInput && start !== null && end !== null) pwInput.setSelectionRange(start, end);
	}

	async function resend() {
		busy = true;
		const backend = await session.start();
		const r = await backend.resendVerification(email.trim(), password);
		busy = false;
		if (r === 'sent') info = t('Verification email resent! Check your spam folder.');
	}

	function signUpInstead() {
		isLogin = false;
		error = info = '';
		offerSignUp = false;
	}

	let opener: HTMLElement | null = null;
	function openReset() {
		opener = document.activeElement as HTMLElement | null;
		resetEmail = email;
		resetOpen = true;
	}

	/** Flutter's Reset Password dialog: closes on Send Link, the result is reported on the form. */
	async function sendReset(e: SubmitEvent) {
		e.preventDefault();
		const to = resetEmail.trim();
		if (!to) return;
		resetBusy = true;
		const backend = await session.start();
		const ok = await backend.resetPassword(to);
		resetBusy = false;
		resetOpen = false;
		await tick();
		opener?.focus(); // the dialog is unmounted, not closed, so the browser does not restore focus
		error = info = '';
		offerSignUp = unverified = false;
		if (ok) info = t('Password reset link sent to {email}.', { email: to });
		else error = t('Failed to send reset email.');
	}
</script>

<svelte:head>
	<title>{isLogin ? 'Sign in' : 'Create account'} | Fluly</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<AuthSplit
	headline={isLogin ? t('Welcome back') : t('Start your journey.')}
	sub={isLogin ? t('Pick up right where you left off.') : t('The most natural way to learn a language.')}
	benefits={isLogin
		? [t('Resume your learning streak'), t('Access 300+ languages'), t('Track vocabulary progress')]
		: [t('Free to get started'), t('300+ languages supported'), t('Game-based lessons that stick')]}
>
	<form onsubmit={submit} aria-labelledby="h">
		<h1 id="h">{isLogin ? t('Sign in') : t('Create account')}</h1>
		{#if !isLogin}
			<label>{t('Name')}<input autocomplete="name" required bind:value={name} data-testid="name" /></label>
		{/if}
		<label>{t('Email')}<input type="email" autocomplete="email" required bind:value={email} data-testid="email" /></label>
		<div class="pw">
			<label for="pw-input">{t('Password')}</label>
			<div class="pw-row">
				<input id="pw-input" bind:this={pwInput} type={showPassword ? 'text' : 'password'} autocomplete={isLogin ? 'current-password' : 'new-password'} required minlength="6" bind:value={password} data-testid="password" />
				<button type="button" class="eye" aria-pressed={showPassword} onpointerdown={(e) => e.preventDefault()} onclick={togglePassword} data-testid="show-password">{showPassword ? t('Hide password') : t('Show password')}</button>
			</div>
		</div>
		<Button type="submit" variant="primary" disabled={busy} data-testid="submit">{isLogin ? t('Sign In') : t('Create Account')}</Button>
		{#if error}<p role="alert" class="err" data-testid="error">{error}</p>{/if}
		{#if offerSignUp}<Button onclick={signUpInstead} data-testid="offer-signup">{t('Sign up').toLocaleUpperCase()}</Button>{/if}
		{#if info}<p role="status" data-testid="info">{info}</p>{/if}
		{#if unverified}<Button onclick={resend} disabled={busy} data-testid="resend">{t('Resend verification email')}</Button>{/if}
		{#if isLogin}<Button variant="quiet" onclick={openReset} data-testid="forgot">{t('Forgot password?')}</Button>{/if}
		<p class="legal" data-testid="legal">
			{t('By continuing, you agree to the ')}<a href="/terms" target="_blank" rel="noopener" data-testid="terms-link">{t('Terms & Conditions')}</a>{t(' and ')}<a href="/privacy" target="_blank" rel="noopener" data-testid="privacy-link">{t('Privacy Policy')}</a>.
		</p>
		<p class="switch">
			{isLogin ? t("Don't have an account?") : t('Already have an account?')}
			<button type="button" class="link" onclick={() => (isLogin = !isLogin)} data-testid="toggle">{isLogin ? t('Sign up') : t('Sign in')}</button>
		</p>
	</form>
</AuthSplit>

{#if resetOpen}
	<Modal title={t('Reset Password')} onclose={() => (resetOpen = false)} testid="reset-dialog">
		<form class="reset" onsubmit={sendReset}>
			<p>{t('Enter your email to receive a password reset link.')}</p>
			<label>{t('Email')}<input type="email" autocomplete="email" required bind:value={resetEmail} data-testid="reset-email" /></label>
			<div class="row">
				<Button onclick={() => (resetOpen = false)} data-testid="reset-cancel">{t('Cancel')}</Button>
				<Button type="submit" variant="primary" disabled={resetBusy} data-testid="reset-send">{t('Send Link')}</Button>
			</div>
		</form>
	</Modal>
{/if}

<style>
	.pw-row {
		display: flex;
		gap: var(--space-2);
	}
	.pw-row input {
		flex: 1;
		inline-size: auto;
	}
	.eye {
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		font-size: 0.875rem;
		color: var(--c-link);
		background: transparent;
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
		white-space: nowrap;
	}
	.eye[aria-pressed='true'] {
		background: var(--c-accent-soft);
	}
	form {
		display: grid;
		gap: var(--space-3);
		inline-size: min(26rem, 100%);
	}
	label,
	.pw {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-1);
	}
	input {
		box-sizing: border-box;
		inline-size: 100%;
		min-inline-size: 0;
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
		color: var(--c-link);
		background: none;
		border: 0;
		cursor: pointer;
		text-decoration: underline;
		min-block-size: 2.75rem;
	}
	h1 {
		margin: 0;
	}
	.legal {
		margin: 0;
		font-size: 0.8125rem;
		text-align: center;
		color: var(--c-muted);
	}
	.legal a {
		font-weight: 700;
		color: var(--c-link);
	}
	.reset {
		display: grid;
		gap: var(--space-3);
	}
	.reset p {
		margin: 0;
	}
	.row {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
	}
</style>
