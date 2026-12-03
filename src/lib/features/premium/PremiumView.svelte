<script lang="ts">
	// /premium: status from the user document, promo-code redemption and a refresh, both through the Supabase `premium` function.
	// Plans and checkout like the app's paywall on Android and web: Gumroad, whose key is then redeemed here.
	// Premium fields are read here and never written by the client.
	import { PUBLIC_SUPABASE_URL } from '$env/static/public';
	import { isTimestampLike, timestampToIso } from '$lib/domain/lesson';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { page } from '$app/state';
	import { BENEFITS, PLANS, SUPPORT_EMAIL, SUPPORT_WHATSAPP, gumroadLink, isPlanId, perMonth, type PlanId } from './plans';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import { PremiumService } from './premium-service';

	const t = i18n.t;
	let code = $state('');
	let busy = $state(false);
	let message = $state('');
	let failed = $state(false);
	let signIn = $state(false);
	let support = $state(false);
	const asked = page.url.searchParams.get('plan');
	let plan = $state<PlanId>(isPlanId(asked) ? asked : '1_month');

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
	<header class="pm-hero">
		<span class="pm-badge" aria-hidden="true">✦ PRO</span>
		<h1 id="pm-h">{t('Reach your goals faster with Fluly Pro')}</h1>
		{#if session.status === 'signed-in'}
			<div class="status" data-testid="pm-status" data-premium={isPremium}>
				<p class="state">{isPremium ? t('You are a Pro Member') : t('You are on the free plan')}</p>
				{#if isPremium}
					<p class="sub">
						{#if type}{t('Plan')}: <span data-testid="pm-type">{type}</span>{/if}
						{#if expires}<span data-testid="pm-expires"> &middot; {t('Renews or ends on')} {fmt(expires)}</span>{:else if type}<span> &middot; {t('No expiry')}</span>{/if}
					</p>
				{/if}
			</div>
		{/if}
	</header>

	<fieldset class="plans" data-testid="pm-plans">
		<legend>{t('Select Plan:')}</legend>
		{#each PLANS as p (p.id)}
			<label class="plan" class:on={plan === p.id} data-testid={`pm-plan-${p.id}`}>
				<input type="radio" name="plan" value={p.id} bind:group={plan} />
				<span class="dot" aria-hidden="true"></span>
				<span class="plan-l">
					<b>{t(p.duration)}</b>
					{#if perMonth(p)}<small>{perMonth(p)}</small>{/if}
				</span>
				<span class="plan-r">
					<b>${p.price.toFixed(2)}</b>
					<small>{t(p.per)}</small>
				</span>
			</label>
		{/each}
	</fieldset>

	<div class="buy">
		<a class="buy-btn" href={gumroadLink(plan)} target="_blank" rel="noopener" data-testid="pm-buy">
			{isPremium ? t('Upgrade Plan') : t('Buy with Gumroad')} <span aria-hidden="true">↗</span>
		</a>
		<button type="button" class="support-btn" onclick={() => (support = true)} data-testid="pm-support">{t('Support')}</button>
	</div>
	<p class="hint">{t('Your key is on the receipt page and in your email. Come back here and enter it below.')}</p>

	{#if session.status === 'guest'}
		<div class="card">
			<p class="muted" data-testid="pm-guest">{t('Sign in to see your Premium status.')}</p>
			<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign in')}</Button>
		</div>
	{:else if session.status === 'signed-in'}
		<form class="card" onsubmit={redeem} aria-labelledby="rd-h">
			<h2 id="rd-h">{t('Redeem a code')}</h2>
			<label class="field">{t('Enter your key or promo code')}<input bind:value={code} autocomplete="off" maxlength="200" data-testid="pm-code" /></label>
			<div class="row">
				<Button type="submit" variant="primary" disabled={busy || code.trim() === ''} data-testid="pm-redeem">{t('Redeem')}</Button>
				<Button onclick={refresh} disabled={busy} data-testid="pm-refresh"><Icon name="refresh" size={18} /> {t('Refresh status')}</Button>
			</div>
			{#if message}<p role={failed ? 'alert' : 'status'} class="msg" class:err={failed} data-testid="pm-message">{message}</p>{/if}
		</form>
	{:else}
		<p class="muted" role="status">{t('Loading...')}</p>
	{/if}

	<section class="benefits" aria-labelledby="pm-b">
		<h2 id="pm-b">{t('Unlock Fluly Pro')}</h2>
		<ul>
			{#each BENEFITS as b (b.note)}
				<li><span class="tick" aria-hidden="true"><Icon name="check" size={16} /></span><span><b>{t(b.note)}</b><span class="muted">{t(b.description)}</span></span></li>
			{/each}
		</ul>
		<p class="muted">{t('Learn from content you already enjoy.')} {t('Study at your own pace.')} {t('Cancel anytime')}</p>
	</section>

	<p class="legal"><a href="/privacy">{t('Privacy Policy')}</a> <span aria-hidden="true">|</span> <a href="/terms">{t('Terms of Use')}</a></p>
</section>

{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}
{#if support}
	<Modal title={t('Contact for manual payment')} onclose={() => (support = false)} testid="pm-support-sheet" sheet dismissible>
		<div class="contact">
			<a href={SUPPORT_EMAIL}><span aria-hidden="true">✉️</span>{t('Contact via Email')}</a>
			<a href={SUPPORT_WHATSAPP} target="_blank" rel="noopener"><span aria-hidden="true">💬</span>{t('Contact via WhatsApp')}</a>
		</div>
	</Modal>
{/if}

<style>
	.pm {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 38rem;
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
	.pm-hero {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-6) var(--space-4) var(--space-4);
		color: #fff;
		background: radial-gradient(120% 90% at 100% 0%, #a855f7 0%, transparent 55%), linear-gradient(135deg, #1e1b4b, #5b21b6);
		border-radius: var(--radius-lg);
		box-shadow: 0 12px 32px rgb(30 27 75 / 0.25);
	}
	.pm-badge {
		justify-self: start;
		padding: 0.2rem 0.6rem;
		font-size: 0.75rem;
		font-weight: 800;
		letter-spacing: 0.1em;
		color: #3b2a00;
		background: linear-gradient(135deg, #fde68a, #f59e0b);
		border-radius: 999px;
	}
	h1 {
		font-size: clamp(1.5rem, 4vw, 2rem);
		line-height: 1.15;
	}
	.status {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3);
		background: rgb(255 255 255 / 0.12);
		border: 1px solid rgb(255 255 255 / 0.25);
		border-radius: var(--radius);
	}
	.status[data-premium='true'] .state {
		color: #86efac;
	}
	.state {
		font-weight: 800;
	}
	.sub {
		font-size: 0.875rem;
		opacity: 0.85;
	}
	.plans {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		margin-block-end: var(--space-2);
		padding: 0;
		font-weight: 700;
	}
	.plan {
		position: relative;
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: var(--space-4);
		cursor: pointer;
		background: var(--c-surface);
		border: 1.5px solid var(--c-border);
		border-radius: var(--radius-lg);
		transition: border-color var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
	}
	.plan:hover {
		border-color: var(--c-border-strong);
	}
	.plan.on {
		background: color-mix(in srgb, #f59e0b 10%, var(--c-surface));
		border: 2px solid #f59e0b;
	}
	.plan input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.plan:has(input:focus-visible) {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.dot {
		flex: none;
		inline-size: 1.25rem;
		block-size: 1.25rem;
		border: 2px solid var(--c-border-strong);
		border-radius: 50%;
	}
	.plan.on .dot {
		border: 6px solid #f59e0b;
	}
	.plan-l,
	.plan-r {
		display: grid;
		gap: 0.15rem;
	}
	.plan-l {
		flex: 1;
	}
	.plan-r {
		text-align: end;
	}
	.plan b {
		font-size: 1.05rem;
	}
	.plan small {
		font-size: 0.8125rem;
		color: var(--c-muted);
	}
	.buy {
		display: flex;
		gap: var(--space-2);
	}
	.buy-btn {
		display: inline-flex;
		flex: 1;
		gap: 0.4rem;
		align-items: center;
		justify-content: center;
		min-block-size: 3.25rem;
		font-size: 1.05rem;
		font-weight: 800;
		color: #fff;
		text-decoration: none;
		background: linear-gradient(135deg, #7c3aed, #4f46e5);
		border-radius: 999px;
		box-shadow: 0 8px 22px rgb(79 70 229 / 0.35);
		transition: transform var(--duration-fast) var(--ease-out), box-shadow var(--duration-base) var(--ease-out);
	}
	.buy-btn:hover {
		transform: translateY(-1px);
		box-shadow: 0 12px 28px rgb(79 70 229 / 0.45);
	}
	.buy-btn:focus-visible,
	.support-btn:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.support-btn {
		min-block-size: 3.25rem;
		padding: 0 var(--space-4);
		font: inherit;
		font-weight: 700;
		color: inherit;
		cursor: pointer;
		background: var(--c-surface);
		border: 1.5px solid var(--c-border-strong);
		border-radius: 999px;
	}
	.hint {
		font-size: 0.875rem;
		color: var(--c-muted);
		text-align: center;
	}
	.card {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
	}
	h2 {
		font-size: 1.1rem;
	}
	.field {
		display: grid;
		gap: var(--space-1);
		font-size: 0.875rem;
		font-weight: 600;
	}
	input:not([type='radio']) {
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		font-weight: 400;
		color: inherit;
		background: var(--c-surface-subtle);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.msg {
		font-weight: 600;
		color: var(--c-known, #16a34a);
	}
	.err {
		color: var(--c-error);
	}
	.benefits {
		display: grid;
		gap: var(--space-3);
	}
	.benefits ul {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.benefits li {
		display: flex;
		gap: var(--space-3);
		align-items: flex-start;
	}
	.benefits li > span:last-child {
		display: grid;
		gap: 0.1rem;
	}
	.tick {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 1.75rem;
		block-size: 1.75rem;
		color: #fff;
		background: linear-gradient(135deg, #22c55e, #16a34a);
		border-radius: 50%;
	}
	.legal {
		display: flex;
		gap: var(--space-2);
		justify-content: center;
		font-size: 0.8125rem;
		color: var(--c-muted);
	}
	.legal a {
		color: inherit;
	}
	.contact {
		display: grid;
		gap: var(--space-2);
	}
	.contact a {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		min-block-size: 3rem;
		padding: 0 var(--space-3);
		font-weight: 700;
		color: inherit;
		text-decoration: none;
		background: var(--c-surface-subtle);
		border-radius: var(--radius);
	}
	.contact a:hover {
		background: var(--c-accent-soft);
	}
</style>
