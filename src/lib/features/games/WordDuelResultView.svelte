<script lang="ts">
	// /games/word-duel/result?session=<id>: the saved result of a finished duel (games/results/{uid}/{sessionId}) and the round list.
	import { parseSession, type DuelSession } from '$lib/domain/games';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { resultPath, sessionPath } from './game-paths';

	let { sessionId }: { sessionId: string } = $props();
	const t = i18n.t;
	let s = $state.raw<DuelSession | null>(null);
	let outcome = $state('');
	let xp = $state(0);
	let status = $state<'loading' | 'ok' | 'missing'>('loading');
	let loaded = '';

	$effect(() => {
		const uid = session.user?.uid;
		if (!uid || loaded === uid) return;
		loaded = uid;
		void (async () => {
			const b = await getBackend();
			const [raw, res] = await Promise.all([b.gameGet(sessionPath(sessionId)).catch(() => null), b.gameGet(resultPath(uid, sessionId)).catch(() => null)]);
			s = raw ? parseSession(sessionId, raw) : null;
			if (!s) return void (status = 'missing');
			outcome = typeof res?.outcome === 'string' ? res.outcome : s.winnerId === null ? 'draw' : s.winnerId === uid ? 'won' : 'lost';
			xp = typeof res?.xpAwarded === 'number' ? res.xpAwarded : 0;
			status = 'ok';
		})();
	});
</script>

<section class="res" aria-labelledby="wr-h">
	<h1 id="wr-h">{t('Results')}</h1>
	{#if session.status === 'guest'}
		<p>{t('Sign in to play.')}</p>
	{:else if status === 'loading'}
		<p role="status">{t('Loading...')}</p>
	{:else if status === 'missing' || !s}
		<p data-testid="wr-missing">{t('This game is not available.')}</p>
		<a href="/game-hub">{t('Game Hub')}</a>
	{:else}
		<h2 data-testid="wr-outcome">{outcome === 'won' ? t('You won!') : outcome === 'lost' ? t('You lost') : t('Draw')}</h2>
		<p data-testid="wr-score">{s.player1.displayName} {s.player1Score} : {s.player2Score} {s.player2?.displayName ?? ''} · +{xp} XP</p>
		<ol data-testid="wr-rounds">
			{#each s.rounds as r (r.roundNumber)}<li>{r.word} = {r.translation} · {r.winnerId === 'draw' || r.winnerId === null ? t('Draw') : r.winnerId === session.user?.uid ? t('You') : t('Opponent')}</li>{/each}
		</ol>
		<a href="/game-hub">{t('Game Hub')}</a>
	{/if}
</section>

<style>
	.res {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 36rem;
		margin-inline: auto;
		padding: var(--space-4);
		justify-items: start;
	}
	h1,
	h2,
	p {
		margin: 0;
	}
</style>
