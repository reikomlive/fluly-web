<script lang="ts">
	// The Speak feed's "Must-Play Games" row (GameHubSection, horizontal) and the incoming Word Duel challenge sheet (ChallengeOverlay).
	// Loaded only for signed-in people. The lobby is the same one the Game Hub uses: it watches the pending challenges and accepts or declines them.
	import { goto } from '$app/navigation';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import ChallengeSheet from './ChallengeSheet.svelte';
	import { Lobby } from './lobby.svelte';
	import { myPlayerDoc } from './me';

	const t = i18n.t;
	const lobby = new Lobby();
	let started = '';
	const current = $derived(lobby.incoming[0] ?? null);

	$effect(() => {
		const uid = session.user?.uid;
		if (session.status !== 'signed-in' || !uid || started === uid) return;
		started = uid;
		void lobby.init(uid);
		return () => lobby.dispose();
	});
	$effect(() => {
		if (lobby.sessionId) void goto(`/games/word-duel?session=${encodeURIComponent(lobby.sessionId)}`);
	});

	function accept() {
		const me = myPlayerDoc();
		if (me && current) void lobby.accept(current, me);
	}
</script>

<section class="games" aria-labelledby="ge-h" data-testid="games-row">
	<h2 id="ge-h"><a href="/game-hub" data-testid="ge-all">{t('Must-Play Games')} ›</a></h2>
	<ul class="cards">
		<li>
			<a class="card" href="/game-hub" data-testid="ge-duel">
				<b><span aria-hidden="true">⚔️</span> {t('Word Duel')}</b>
				<span class="muted">{t('Challenge a player. First to translate wins.')}</span>
				<span class="play">{t('Play')}</span>
			</a>
		</li>
		<li>
			<a class="card" href="/games/lingua-squash" data-testid="ge-squash">
				<b><span aria-hidden="true">🏃</span> {t('Lingua Squash')}</b>
				<span class="muted">{t('The Phonetic Run. Speak to squash obstacles!')}</span>
				<span class="play">{t('Play')}</span>
			</a>
		</li>
	</ul>
</section>
{#if current}
	{#key current.challengeId}
		<ChallengeSheet challenge={current} onaccept={accept} ondecline={() => lobby.decline(current)} />
	{/key}
{/if}

<style>
	.games {
		display: grid;
		gap: var(--space-2);
	}
	h2 {
		margin: 0;
		font-size: 1.15rem;
	}
	h2 a {
		color: inherit;
		text-decoration: none;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		display: grid;
		gap: var(--space-1);
		block-size: 100%;
		padding: var(--space-3);
		color: inherit;
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.muted {
		color: var(--c-muted);
	}
	.play {
		justify-self: start;
		padding: var(--space-1) var(--space-3);
		color: #fff;
		background: var(--c-accent, #2e7d32);
		border-radius: var(--radius);
	}
</style>
