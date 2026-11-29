<script lang="ts">
	// /invite: port of InviteFriendsScreen (packages/shared_ui/lib/screens/invite/invite_friends_screen.dart). Shows this person's code with copy and
	// share, and a field to apply a friend's code. Everything goes through the Supabase `referral` function; the web never writes a coin field.
	import { PUBLIC_SUPABASE_URL } from '$env/static/public';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import { ReferralService, type ReferralOutcome } from './referral-service';

	const t = i18n.t;
	let signIn = $state(false);
	let code = $state<string | null>(null);
	let loadingCode = $state(true);
	let friendCode = $state('');
	let redeeming = $state(false);
	let message = $state('');
	let failed = $state(false);
	let loadedFor: string | null = null;

	async function service() {
		const backend = await getBackend();
		return new ReferralService({ baseUrl: PUBLIC_SUPABASE_URL, getToken: () => backend.getIdToken() });
	}

	// initState -> _loadCode: once per signed-in person.
	$effect(() => {
		const uid = session.status === 'signed-in' ? (session.user?.uid ?? null) : null;
		if (!uid || loadedFor === uid) return;
		loadedFor = uid;
		loadingCode = true;
		void (async () => {
			let loaded: string | null = null;
			try {
				loaded = await (await service()).myCode();
			} catch {
				// shown as "could not be loaded" below
			}
			if (loadedFor !== uid) return;
			code = loaded;
			loadingCode = false;
		})();
	});

	const show = (text: string, bad = false) => {
		message = text;
		failed = bad;
	};

	async function copy() {
		if (!code) return;
		try {
			await navigator.clipboard.writeText(code);
			show(t('Code copied'));
		} catch {
			show(t('Something went wrong. Please try again.'), true);
		}
	}

	async function share() {
		if (!code) return;
		const text = t('Learn a language with me on Fluly. Enter my code {code} after you sign up and we both get coins.', { code });
		if (typeof navigator.share === 'function') {
			try {
				await navigator.share({ text });
			} catch {
				// the person closed the share sheet
			}
			return;
		}
		try {
			await navigator.clipboard.writeText(text);
			show(t('Invitation copied'));
		} catch {
			show(t('Something went wrong. Please try again.'), true);
		}
	}

	// The messages of InviteFriendsScreen._redeem, one literal t() call each so the key scanner sees them.
	const outcomeText = (o: ReferralOutcome): string =>
		({
			success: t('Code applied. You both got coins!'),
			invalid: t('That code was not found.'),
			own: t("You can't use your own code."),
			tooOld: t('Codes only work within 14 days of signing up.'),
			already: t("You've already used a code."),
			limit: t('This code has reached its invite limit.'),
			error: t('Something went wrong. Please try again.')
		})[o];

	async function redeem(e: SubmitEvent) {
		e.preventDefault();
		const typed = friendCode.trim();
		if (typed === '' || redeeming) return;
		redeeming = true;
		const outcome = await (await service()).redeem(typed);
		redeeming = false;
		if (outcome === 'success') {
			void session.refreshProfile(); // AuthCheckRequested: the function credited users/{uid}.wallet
			friendCode = '';
		}
		show(outcomeText(outcome), outcome !== 'success');
	}
</script>

<section class="iv" aria-labelledby="iv-h">
	<h1 id="iv-h">{t('Invite friends')}</h1>
	{#if session.status === 'guest'}
		<p class="muted" data-testid="iv-guest">{t('Sign in to invite friends.')}</p>
		<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign in')}</Button>
	{:else if session.status === 'signed-in'}
		<p class="lead">{t('You and each friend you invite get 50 coins. That is enough to repair a streak.')}</p>
		<h2>{t('Your code')}</h2>
		{#if loadingCode}
			<p class="muted" role="status" data-testid="iv-loading">{t('Loading...')}</p>
		{:else if code === null}
			<p data-testid="iv-code-error">{t('Your code could not be loaded. Please try again later.')}</p>
		{:else}
			<div class="card">
				<strong class="code" data-testid="iv-code">{code}</strong>
				<Button variant="default" onclick={copy} data-testid="iv-copy">{t('Copy')}</Button>
			</div>
			<Button variant="primary" onclick={share} data-testid="iv-share">{t('Share your code')}</Button>
		{/if}

		<h2>{t('Got a code from a friend?')}</h2>
		<form onsubmit={redeem}>
			<label for="iv-friend">{t("Friend's code")}</label>
			<input id="iv-friend" data-testid="iv-friend" bind:value={friendCode} autocomplete="off" autocapitalize="characters" spellcheck="false" />
			<Button type="submit" variant="default" disabled={redeeming} data-testid="iv-apply">{t('Apply code')}</Button>
		</form>
		<p class="msg" class:bad={failed} role="status" aria-live="polite" data-testid="iv-message">{message}</p>
	{:else}
		<p class="muted" role="status">{t('Loading...')}</p>
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.iv {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 36rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2,
	p {
		margin: 0;
	}
	h2 {
		font-size: 1.1rem;
		margin-block-start: var(--space-3);
	}
	.lead {
		font-size: 1.05rem;
	}
	.muted {
		color: var(--c-muted);
	}
	.card {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.code {
		font-size: 1.5rem;
		letter-spacing: 0.12em;
		user-select: all;
		overflow-wrap: anywhere;
	}
	form {
		display: grid;
		gap: var(--space-2);
	}
	input {
		min-block-size: 2.75rem;
		padding: 0 var(--space-3);
		font: inherit;
		text-transform: uppercase;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.msg {
		min-block-size: 1.5rem;
	}
	.bad {
		color: var(--c-danger, #b3261e);
	}
</style>
