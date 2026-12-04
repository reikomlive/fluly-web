<script lang="ts">
	// Library (screens/library/library_screen.dart): only what the person saved or made: playlists, imported lessons, saved stories
	// and favourite videos for the language. Discovering lessons happens on Home (and its "All lessons" page).
	import { onMount, type Component } from 'svelte';
	import SkeletonCards from '$lib/ui/SkeletonCards.svelte';
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { currentLearner } from './learner.svelte';
	import OwnLibrary from '../library/OwnLibrary.svelte';
	import PlaylistsSection from '../library/PlaylistsSection.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import ImportButton from '../library/ImportButton.svelte';
	import ManagerButton from '../downloads/ManagerButton.svelte';

	const t = i18n.t;
	let signInOpen = $state(false);
	let ownEmpty = $state(false);
	let playlistCount = $state(-1);
	// The active downloads card and its service are fetched after the page is up (nothing shows until a download is queued or paused).
	let ActiveCard = $state<Component | null>(null);
	onMount(() => void import('../downloads/ActiveDownloadsCard.svelte').then((m) => (ActiveCard = m.default)));

	const learner = $derived(session.status === 'unknown' ? null : currentLearner());
	const languageName = $derived(learner ? (AVAILABLE_LANGUAGES.find(([c]) => c === learner.language)?.[1] ?? learner.language) : '');
	// "Library is empty" only once both reads have answered (_buildEmptyStateCheck waits for the playlists too).
	const empty = $derived(ownEmpty && playlistCount === 0);
</script>

<section class="library" aria-labelledby="lib-h">
	<header>
		<h1 id="lib-h">{t('Library')}</h1>
		{#if learner}<p class="sub">{t('Learning')} <strong>{languageName}</strong></p>{/if}
		{#if learner}<div class="import-slot"><ImportButton uid={learner.signedIn ? (learner.uid ?? null) : null} language={learner.language} onsignin={() => (signInOpen = true)} />{#if learner.signedIn}<ManagerButton />{/if}</div>{/if}
	</header>

	{#if learner?.signedIn && learner.uid}
		{#if ActiveCard}<ActiveCard />{/if}
		{#key `${learner.uid}:${learner.language}`}<PlaylistsSection uid={learner.uid} language={learner.language} bind:count={playlistCount} />{/key}
		<OwnLibrary uid={learner.uid} language={learner.language} bind:empty={ownEmpty} />
		{#if empty}
			<div class="empty" data-testid="library-empty">
				<svg width="72" height="72" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.5C10.5 5 8 4.5 4 4.5v13c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-13c-4 0-6.5.5-8 2zM12 6.5v13" /></svg>
				<h2>{t('Library is empty')}</h2>
				<p>{t('Lessons you favourite, import or create show up here.')}</p>
				<a class="btn primary" href="/home" data-testid="library-discover">{t('Discover lessons')}</a>
			</div>
		{/if}
	{:else if learner && !learner.signedIn && session.status === 'guest'}
		<section class="guest" aria-labelledby="guest-h" data-testid="library-guest">
			<svg width="40" height="40" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
			<h2 id="guest-h">{t('To see your library you have to login')}</h2>
			<Button variant="primary" onclick={() => (signInOpen = true)} data-testid="library-signin">{t('Create Account to Save lessons')}</Button>
		</section>
	{:else}
		<SkeletonCards count={4} testid="library-skeleton" />
	{/if}
</section>
{#if signInOpen}<SignInDialog onclose={() => (signInOpen = false)} />{/if}

<style>
	.library {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 72rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2 {
		margin: 0;
	}
	/* Title and language on the left, Import on the right (wraps under on narrow screens). */
	.library > header {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		column-gap: var(--space-3);
	}
	.library > header > :not(.import-slot) {
		grid-column: 1;
	}
	.import-slot {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		grid-column: 2;
		grid-row: 1 / span 2;
	}
	.sub {
		color: var(--c-muted);
		margin: 0;
	}
	.empty {
		display: grid;
		justify-items: center;
		gap: var(--space-3);
		padding: var(--space-8, 4rem) var(--space-4);
		text-align: center;
		color: var(--c-muted);
	}
	.empty svg {
		color: color-mix(in srgb, var(--c-accent) 35%, transparent);
	}
	.empty h2 {
		font-size: 1.15rem;
		color: var(--c-text);
	}
	.empty p {
		margin: 0;
		max-inline-size: 28ch;
	}
	.empty .btn {
		text-decoration: none;
	}
	.guest {
		display: grid;
		justify-items: center;
		gap: var(--space-3);
		padding: var(--space-6) var(--space-4);
		text-align: center;
		color: var(--c-muted);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
	}
	.guest svg {
		color: var(--c-accent);
	}
	.guest h2 {
		font-size: 1.05rem;
		color: var(--c-text);
	}
</style>
