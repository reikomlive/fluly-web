<script lang="ts">
	// /profile for the signed-in person (ProfileScreen). Journey, invitations and My Practice are Flutter-only for now.
	import { FLUTTER_ORIGIN } from '$lib/config';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';

	const t = i18n.t;
	let signIn = $state(false);
	const doc = $derived(session.profile?.doc ?? {});
	const photo = $derived(typeof doc.photoUrl === 'string' && doc.photoUrl.startsWith('https://') ? doc.photoUrl : null);
	const name = $derived(session.profile?.displayName || session.user?.displayName || '');
</script>

<section class="p" aria-labelledby="me-h">
	{#if session.status === 'guest'}
		<h1 id="me-h">{t('Profile')}</h1>
		<p class="muted" data-testid="profile-guest">{t('Sign in to see your profile.')}</p>
		<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign in')}</Button>
	{:else if session.status === 'signed-in'}
		<header>
			{#if photo}<img src={photo} alt="" width="96" height="96" referrerpolicy="no-referrer" />{:else}<span class="avatar" aria-hidden="true">{(name || '?').slice(0, 1).toUpperCase()}</span>{/if}
			<div>
				<h1 id="me-h" data-testid="me-name">{name}</h1>
				<a href="/edit_profile" data-testid="edit-link">{t('Edit profile')}</a>
			</div>
		</header>
		<ul class="rows">
			<li><a href="/progress" data-testid="row-progress"><strong>{t('Journey')}</strong><span class="muted">{t('Your progress, goals, and learning activity')}</span></a></li>
			<li><a href="/settings" data-testid="row-settings"><strong>{t('Account & app settings')}</strong><span class="muted">{t('Preferences, data, and account access')}</span></a></li>
			<li><a href={`${FLUTTER_ORIGIN}/profile`} data-sveltekit-reload data-testid="row-invite"><strong>{t('Invite friends')}</strong><span class="muted">{t('Open in the Fluly app')}</span></a></li>
			<li><a href={`${FLUTTER_ORIGIN}/profile`} data-sveltekit-reload><strong>{t('My Practice')}</strong><span class="muted">{t('Open in the Fluly app')}</span></a></li>
		</ul>
		<p class="muted legal">© 2026 FLULY LTD. &middot; <a href="/privacy" data-sveltekit-reload>{t('Privacy')}</a> &middot; <a href="/terms" data-sveltekit-reload>{t('Terms')}</a></p>
	{:else}
		<p class="muted" role="status">{t('Loading...')}</p>
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.p {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 44rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	header {
		display: flex;
		gap: var(--space-4);
		align-items: center;
	}
	img,
	.avatar {
		inline-size: 6rem;
		block-size: 6rem;
		border-radius: 50%;
		object-fit: cover;
	}
	.avatar {
		display: grid;
		place-items: center;
		font-size: 2.5rem;
		font-weight: 800;
		background: var(--c-border);
	}
	h1 {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
		margin: 0;
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--space-2);
	}
	.rows a {
		display: grid;
		gap: 2px;
		padding: var(--space-3) var(--space-4);
		min-block-size: 2.75rem;
		color: var(--c-text);
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
</style>
