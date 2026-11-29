<script lang="ts">
	// /premium: status from the user document, promo-code redemption and a refresh, both through the Supabase `premium` function.
	// No purchase flow on web (Flutter has none). Premium fields are read here and never written by the client.
	import { PUBLIC_SUPABASE_URL } from '$env/static/public';
	import { isTimestampLike, timestampToIso } from '$lib/domain/lesson';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import { PremiumService } from './premium-service';

	const t = i18n.t;
	let code = $state('');
	let busy = $state(false);
	let message = $state('');
	let failed = $state(false);
	let signIn = $state(false);

	const doc = $derived(session.profile?.doc ?? {});
	const isPremium = $derived(session.profile?.isPremium === true);
	const type = $derived(typeof doc.premiumType === 'string' ? doc.premiumType : null);
	const expires = $derived(isTimestampLike(doc.subscriptionExpiry) ? new Date(timestampToIso(doc.subscriptionExpiry)) : null);
	const fmt = (d: Date) => d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

	async function service() {
		const backend = await getBackend();
		return new PremiumService({ baseUrl: PUBLIC_SUPABASE_URL, getToken: () => backend.getIdToken() });
	}

	async function redeem(e: SubmitEvent) {
		e.preventDefault();
		if (busy || code.trim() === '') return;
		busy = true;
		message = '';
		failed = false;
		try {
			const premium = await (await service()).redeemCode(code);
			await session.refreshProfile(); // the server updated users/{uid}; read it back
			message = premium ? t('Premium is active. Thank you!') : t('Code accepted.');
			code = '';
		} catch (err) {
			failed = true;
			message = (err as Error).message.replace(/^Exception: /, '');
		}
		busy = false;
	}

	async function refresh() {
		if (busy) return;
		busy = true;
		message = '';
		failed = false;
		const r = await (await service()).refresh();
		if (r.ok) {
			await session.refreshProfile();
			message = t('Your Premium status is up to date.');
		} else {
			failed = true;
			message = r.message ?? t('Something went wrong. Please try again.');
		}
		busy = false;
	}
</script>

<section class="pm" aria-labelledby="pm-h">
	<h1 id="pm-h">{t('Premium')}</h1>
	{#if session.status === 'guest'}
		<p class="muted" data-testid="pm-guest">{t('Sign in to see your Premium status.')}</p>
		<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign in')}</Button>
	{:else if session.status === 'signed-in'}
		<div class="status" data-testid="pm-status" data-premium={isPremium}>
			<p class="state">{isPremium ? t('Premium is active') : t('You are on the free plan')}</p>
			{#if isPremium}
				<p class="muted">
					{#if type}{t('Plan')}: <span data-testid="pm-type">{type}</span>{/if}
					{#if expires}<span data-testid="pm-expires"> &middot; {t('Renews or ends on')} {fmt(expires)}</span>{:else if type}<span> &middot; {t('No expiry')}</span>{/if}
				</p>
			{/if}
		</div>
		<form onsubmit={redeem} aria-labelledby="rd-h">
			<h2 id="rd-h">{t('Redeem a code')}</h2>
			<label>{t('Promo code or Gumroad key')}<input bind:value={code} autocomplete="off" maxlength="200" data-testid="pm-code" /></label>
			<Button type="submit" variant="primary" disabled={busy || code.trim() === ''} data-testid="pm-redeem">{t('Redeem')}</Button>
		</form>
		<div>
			<Button onclick={refresh} disabled={busy} data-testid="pm-refresh">{t('Refresh status')}</Button>
		</div>
		{#if message}<p role={failed ? 'alert' : 'status'} class:err={failed} data-testid="pm-message">{message}</p>{/if}
		<p class="muted">{t('Premium subscriptions are managed in the Fluly mobile app.')}</p>
	{:else}
		<p class="muted" role="status">{t('Loading...')}</p>
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.pm {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 36rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2,
	p {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
	}
	.state {
		font-size: 1.25rem;
		font-weight: 700;
	}
	.status {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	form {
		display: grid;
		gap: var(--space-2);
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
</style>
