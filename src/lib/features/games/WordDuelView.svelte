<script lang="ts">
	// /games/word-duel?session=<id>: the duel, driven by the session document. /games/word-duel/result?session=<id> shows a finished one.
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { DuelGame } from './duel.svelte';
	import { myPlayerDoc } from './me';

	let { sessionId }: { sessionId: string } = $props();
	const t = i18n.t;
	let game = $state<DuelGame | null>(null);
	let answer = $state('');
	let confirmLeave = $state(false);

	$effect(() => {
		const uid = session.user?.uid;
		const me = session.status === 'signed-in' ? myPlayerDoc() : null;
		if (!uid || !me || game) return;
		const g = new DuelGame(sessionId, uid);
		game = g;
		void g.start(me);
	});
	onDestroy(() => game?.dispose());

	async function send(e: SubmitEvent) {
		e.preventDefault();
		const v = answer;
		answer = '';
		await game?.submit(v);
	}
	const round = $derived(game?.round ?? null);
</script>

<section class="duel" aria-labelledby="wd-h">
	<h1 id="wd-h">{t('Word Duel')}</h1>
	{#if session.status === 'guest'}
		<p data-testid="wd-guest">{t('Sign in to play.')}</p>
	{:else if !game || game.phase === 'loading'}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else if game.phase === 'error'}
		<p role="alert" data-testid="wd-error">{t(game.error)}</p>
		<a href="/game-hub">{t('Game Hub')}</a>
	{:else if game.phase === 'waiting'}
		<p role="status" data-testid="wd-waiting">{t('Waiting for opponent...')}</p>
		<Button variant="quiet" onclick={() => game?.abandon()}>{t('Cancel')}</Button>
	{:else if game.phase === 'countdown'}
		<p class="big" role="status" data-testid="wd-countdown">{game.countdown}</p>
		<p>{game.session?.player1.displayName} {t('vs')} {game.session?.player2?.displayName}</p>
	{:else if game.phase === 'round' || game.phase === 'roundResult'}
		<p class="score" data-testid="wd-score" aria-live="polite">{game.session?.player1.userId === game.me ? game.session?.player1.displayName : game.session?.player2?.displayName} {game.myScore} : {game.opponentScore} {game.opponent?.displayName}</p>
		<p class="muted">{t('Round {n} of {total}', { n: (game.session?.currentRoundIndex ?? 0) + 1, total: game.session?.totalRounds ?? 0 })} · <span data-testid="wd-time">{game.timeLeft}</span> s</p>
		{#if round}
			<p class="word" data-testid="wd-word">{round.word}</p>
			{#if game.phase === 'round' && !game.answered}
				<form onsubmit={send} class="row">
					<input bind:value={answer} placeholder={t('Type the translation')} aria-label={t('Type the translation')} autocomplete="off" data-testid="wd-answer" />
					<Button type="submit" variant="primary" data-testid="wd-send">{t('Send')}</Button>
				</form>
			{:else if game.answered}
				<p role="status" data-testid="wd-feedback">{game.myAnswerCorrect ? t('Correct!') : t('Not quite.')} {t('Answer')}: {round.translation}</p>
			{:else}
				<p role="status" data-testid="wd-feedback">{t("Time's up!")} {t('Answer')}: {round.translation}</p>
			{/if}
		{/if}
		<Button variant="quiet" onclick={() => (confirmLeave = true)} data-testid="wd-leave">{t('Leave')}</Button>
		{#if confirmLeave}
			<p role="alert">{t('Leaving ends the game for both players.')} <Button variant="primary" onclick={() => game?.abandon()} data-testid="wd-leave-confirm">{t('Leave')}</Button> <Button variant="quiet" onclick={() => (confirmLeave = false)}>{t('Cancel')}</Button></p>
		{/if}
	{:else if game.phase === 'over' && game.result}
		<h2 data-testid="wd-outcome">{game.result.outcome === 'won' ? t('You won!') : game.result.outcome === 'lost' ? t('You lost') : t('Draw')}</h2>
		<p data-testid="wd-final">{game.result.myScore} : {game.result.opponentScore} · {game.result.opponentName} · +{game.result.xpAwarded} XP</p>
		<div class="row"><a href="/game-hub" data-testid="wd-hub">{t('Game Hub')}</a> <a href={`/games/word-duel/result?session=${encodeURIComponent(sessionId)}`}>{t('Results')}</a></div>
	{:else if game.phase === 'abandoned'}
		<p role="status" data-testid="wd-abandoned">{t('The game was abandoned.')}</p>
		<Button variant="primary" onclick={() => goto('/game-hub')}>{t('Game Hub')}</Button>
	{/if}
</section>

<style>
	.duel {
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
	.big {
		font-size: 4rem;
		font-weight: 800;
	}
	.word {
		font-size: 2rem;
		font-weight: 800;
		overflow-wrap: anywhere;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		inline-size: 100%;
	}
	.muted {
		color: var(--c-muted);
	}
	input {
		flex: 1 1 10rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
</style>
