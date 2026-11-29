<script lang="ts">
	// /leaderboard: the league bracket (30) and the learners of the current language (50), best xp first, with Load more.
	// Rows show public fields only (name, photo, level, streak, xp): the page never asks for or shows email or location.
	import { tick } from 'svelte';
	import { PROMOTION_COUNT, languageQuery, leagueFromXp, leagueQuery, type LeaderboardQuery, type PublicUserCard } from '$lib/domain/social';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';

	const t = i18n.t;
	type Tab = 'league' | 'language';
	let tab = $state<Tab>('league');
	let rows = $state.raw<Record<Tab, PublicUserCard[]>>({ league: [], language: [] });
	let cursors = $state.raw<Record<Tab, unknown | null | undefined>>({ league: undefined, language: undefined });
	let failed = $state<Record<Tab, boolean>>({ league: false, language: false });
	let busy = $state(false);
	let signIn = $state(false);
	let listEl: HTMLElement | null = null;
	let loadedFor = '';

	const me = $derived(session.user?.uid ?? '');
	const myXp = $derived(typeof session.profile?.doc.xp === 'number' ? (session.profile.doc.xp as number) : 0);
	const language = $derived(session.profile?.currentLanguage ?? '');
	const langLabel = $derived(language ? language.toUpperCase() : 'Global');
	const myLeague = $derived(leagueFromXp(myXp));
	const query = (x: Tab): LeaderboardQuery => (x === 'league' ? leagueQuery(myLeague) : languageQuery(language));
	const list = $derived(rows[tab]);
	/** LeaderboardList._userXp: the league header follows the xp in the list (0 when the person is not in it). */
	const headerLeague = $derived(leagueFromXp(list.find((u) => u.id === me)?.xp ?? 0));

	$effect(() => {
		if (!me) return;
		const key = `${me}:${language}:${myLeague.league}`;
		if (key === loadedFor) return;
		loadedFor = key;
		rows = { league: [], language: [] };
		cursors = { league: undefined, language: undefined };
		void more('league', false);
		void more('language', false);
	});

	async function more(x: Tab, focusFirst: boolean) {
		if (busy && focusFirst) return;
		if (cursors[x] === null) return;
		const before = rows[x].length;
		try {
			const page = await (await getBackend()).queryLeaderboard(query(x), cursors[x] ?? null);
			rows = { ...rows, [x]: [...rows[x], ...page.items] };
			cursors = { ...cursors, [x]: page.next };
			failed = { ...failed, [x]: false };
		} catch {
			failed = { ...failed, [x]: true };
		}
		if (focusFirst) {
			await tick();
			listEl?.querySelectorAll<HTMLElement>('a[data-testid="lb-row"]')[before]?.focus();
		}
	}
	const levelOf = (u: PublicUserCard) => u.languageLevels[u.currentLanguage] ?? t('New');
</script>

<section class="lb" aria-labelledby="lb-h">
	<h1 id="lb-h">{t('Leaderboard')}</h1>
	{#if session.status === 'guest'}
		<p class="muted" data-testid="lb-guest">{t('Sign in to see the leaderboard.')}</p>
		<Button variant="primary" onclick={() => (signIn = true)}>{t('Sign in')}</Button>
	{:else if session.status !== 'signed-in'}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else}
		<div class="tabs" role="tablist" aria-label={t('Leaderboard')}>
			<button type="button" role="tab" aria-selected={tab === 'league'} class:on={tab === 'league'} onclick={() => (tab = 'league')} data-testid="lb-tab-league">{t('My League')}</button>
			<button type="button" role="tab" aria-selected={tab === 'language'} class:on={tab === 'language'} onclick={() => (tab = 'language')} data-testid="lb-tab-language">{t('Learning {language}', { language: langLabel })}</button>
		</div>
		<div role="tabpanel" bind:this={listEl} aria-live="polite">
			{#if failed[tab] && list.length === 0}
				<p role="alert" class="muted" data-testid="lb-error">{t('Failed to load language data. Check Debug Console for Index Link.')}</p>
			{:else if list.length === 0 && cursors[tab] === null}
				<p class="muted" data-testid="lb-empty">{t('No learners found for this language.')}</p>
			{:else if list.length > 0}
				<p class="league" data-testid="lb-league">{headerLeague.emoji} {headerLeague.name}</p>
				<ol class="rows">
					{#each list as u, i (u.id)}
						{@const rank = i + 1}
						{#if tab === 'league' && rank === 1}<li class="zone up" data-testid="lb-promo"><b>{t('PROMOTION ZONE')}</b> {t('Top {count} advance to next league', { count: PROMOTION_COUNT })}</li>{/if}
						{#if tab === 'league' && rank === list.length - 2 && list.length > 10}<li class="zone down" data-testid="lb-demo"><b>{t('DEMOTION ZONE')}</b> {t('Work harder to stay here!')}</li>{/if}
						<li>
							<a class="row" class:me={u.id === me} class:after-podium={tab === 'league' && rank === 4} href={`/profile-details/${encodeURIComponent(u.id)}`} data-testid="lb-row">
								<span class="rank">{rank}</span>
								<span class="avatar">{#if u.photoUrl}<img src={u.photoUrl} alt="" width="40" height="40" loading="lazy" />{:else}{(u.displayName[0] ?? '?').toUpperCase()}{/if}</span>
								<span class="who"><b>{u.displayName}</b><span class="muted">{u.currentLanguage.toUpperCase()} {levelOf(u)} &middot; {u.streakDays} 🔥</span></span>
								<span class="xp">{u.xp} XP</span>
							</a>
						</li>
					{/each}
				</ol>
				{#if cursors[tab] !== null}<Button onclick={() => more(tab, true)} data-testid="lb-more">{t('Load more')}</Button>{/if}
			{:else}
				<p class="muted" role="status">{t('Loading...')}</p>
			{/if}
		</div>
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.lb {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 40rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	p {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
	}
	.tabs {
		display: flex;
		gap: var(--space-2);
	}
	.tabs button {
		flex: 1;
		min-block-size: 2.75rem;
		font: inherit;
		font-weight: 700;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.tabs .on {
		border-color: var(--c-accent, #6d28d9);
		border-width: 2px;
	}
	.league {
		font-size: 1.25rem;
		font-weight: 800;
	}
	.rows {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-block-size: 3.5rem;
		padding: var(--space-2) var(--space-3);
		color: inherit;
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.row.me {
		border-color: var(--c-accent, #6d28d9);
		border-width: 2px;
	}
	.rank {
		min-inline-size: 1.75rem;
		font-weight: 800;
		text-align: center;
	}
	.avatar {
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		overflow: hidden;
		font-weight: 800;
		background: var(--c-border);
		border-radius: 50%;
	}
	.avatar img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
	.who {
		display: grid;
		flex: 1;
		min-inline-size: 0;
	}
	.who b {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.xp {
		font-weight: 800;
		white-space: nowrap;
	}
	.zone {
		padding: var(--space-2) var(--space-3);
		border-radius: var(--radius);
	}
	.zone.up {
		background: rgb(21 128 61 / 0.12);
	}
	.zone.down {
		background: rgb(185 28 28 / 0.12);
	}
	.after-podium {
		margin-block-start: var(--space-2);
	}
</style>
