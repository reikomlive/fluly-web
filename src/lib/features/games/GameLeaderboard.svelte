<script lang="ts">
	// The Word Duel leaderboard: games/wordDuel/leaderboards ordered by xpFromGames, top 20 (MatchmakingService.getLeaderboard), with the names of the players.
	// Flutter has the query but no screen for it. The rows are written by each player after a duel (see duel.svelte.ts); only public card fields are shown.
	import { LEADERBOARD_LIMIT, leaderboardRows, type LeaderboardRow } from '$lib/domain/games';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { DUEL_KEY } from './game-paths';

	const t = i18n.t;
	let rows = $state.raw<LeaderboardRow[] | null>(null);
	let names = $state.raw<Record<string, string>>({});
	let failed = $state(false);
	let loadedFor = '';

	const me = $derived(session.user?.uid ?? '');

	async function load() {
		failed = false;
		rows = null;
		try {
			const backend = await getBackend();
			const list = leaderboardRows(await backend.getGameLeaderboard(DUEL_KEY, LEADERBOARD_LIMIT));
			rows = list;
			const cards = await backend.getPublicUsers(list.map((r) => r.userId)).catch(() => []);
			names = Object.fromEntries(cards.map((c) => [c.id, c.displayName]));
		} catch {
			failed = true;
		}
	}

	$effect(() => {
		if (session.status !== 'signed-in' || !me || loadedFor === me) return;
		loadedFor = me;
		void load();
	});
</script>

{#if session.status === 'signed-in'}
	<section class="lb" aria-labelledby="lb-h" data-testid="gh-leaderboard">
		<h2 id="lb-h">{t('Leaderboard')}: {t('Word Duel')}</h2>
		{#if failed}
			<p role="alert" data-testid="gh-lb-error">{t('Could not load the leaderboard.')} <Button variant="quiet" onclick={load}>{t('Try again')}</Button></p>
		{:else if rows === null}
			<p class="muted" role="status">{t('Loading...')}</p>
		{:else if rows.length === 0}
			<p class="muted" data-testid="gh-lb-empty">{t('No games played yet.')}</p>
		{:else}
			<table>
				<thead>
					<tr><th scope="col">{t('Rank')}</th><th scope="col">{t('Player')}</th><th scope="col">{t('Wins')}</th><th scope="col">{t('Games')}</th><th scope="col">{t('XP')}</th></tr>
				</thead>
				<tbody>
					{#each rows as r, i (r.userId)}
						<tr class:me={r.userId === me} data-testid="gh-lb-row">
							<td>{i + 1}</td>
							<th scope="row"><a href={`/profile-details/${encodeURIComponent(r.userId)}`}>{r.userId === me ? t('You') : (names[r.userId] ?? '')}</a></th>
							<td>{r.wins}</td>
							<td>{r.gamesPlayed}</td>
							<td data-testid="gh-lb-xp">{r.xpFromGames}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</section>
{/if}

<style>
	.lb {
		display: grid;
		gap: var(--space-2);
	}
	h2,
	p {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
	}
	table {
		inline-size: 100%;
		border-collapse: collapse;
	}
	th,
	td {
		padding: var(--space-2);
		text-align: start;
		border-block-end: 1px solid var(--c-border);
	}
	thead th {
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	tbody th {
		font-weight: 600;
	}
	.me {
		background: var(--c-surface);
		font-weight: 800;
	}
</style>
