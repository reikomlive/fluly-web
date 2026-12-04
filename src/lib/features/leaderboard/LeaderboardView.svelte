<script lang="ts">
	// /leaderboard: the league bracket (30) and the learners of the current language (50), best xp first, with Load more.
	// Rows show public fields only (name, photo, level, streak, xp): the page never asks for or shows email or location.
	import { tick } from 'svelte';
	import { languageFlag } from '$lib/domain/flags';
	import { LEAGUES, PROMOTION_COUNT, languageQuery, leagueFromXp, leagueQuery, type LeaderboardQuery, type PublicUserCard } from '$lib/domain/social';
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
	// LeagueConstants primary and badgeBg per league (Flutter's glow is the shadow colour).
	const LEAGUE_LOOK: Record<string, { primary: string; glow: string; badge: string }> = {
		bronze: { primary: '#cd7f32', glow: '#cd7f32', badge: '#5c3317' },
		silver: { primary: '#b0b7c3', glow: '#b0b7c3', badge: '#3a3f4b' },
		gold: { primary: '#ffd700', glow: '#ffd700', badge: '#4a3800' },
		platinum: { primary: '#8ecae6', glow: '#8ecae6', badge: '#1a3a4a' },
		diamond: { primary: '#89cff0', glow: '#5b52f0', badge: '#1b1240' },
		obsidian: { primary: '#b39ddb', glow: '#7c4dff', badge: '#120a2a' }
	};
	const lookOf = (league: string) => LEAGUE_LOOK[league] ?? LEAGUE_LOOK.bronze;
	// LeaderboardTile: gold, silver and bronze trophies for the first three ranks.
	const TROPHY = ['#ffd700', '#c0c0c0', '#cd7f32'];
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
				{@const look = lookOf(headerLeague.league)}
				<div class="league" data-testid="lb-league" data-league={headerLeague.league} style:--lp={look.primary} style:--lg={look.glow} style:--lb={look.badge}>
					<span class="emoji" aria-hidden="true">{headerLeague.emoji}</span>
					<span class="lname"><b>{headerLeague.name}</b><span class="lsub">{t('Current League')}</span></span>
					<span class="pips" aria-hidden="true" data-testid="lb-pips">
						{#each [...LEAGUES].reverse() as l (l.league)}<i class:cur={l.league === headerLeague.league}></i>{/each}
					</span>
				</div>
				<ol class="rows">
					{#each list as u, i (u.id)}
						{@const rank = i + 1}
						{#if tab === 'league' && rank === 1}<li class="zone up" data-testid="lb-promo"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 11 6-6 6 6M6 19l6-6 6 6" /></svg><span><b>{t('PROMOTION ZONE')}</b> <span class="zs">{t('Top {count} advance to next league', { count: PROMOTION_COUNT })}</span></span></li>{/if}
						{#if tab === 'league' && rank === list.length - 2 && list.length > 10}<li class="zone down" data-testid="lb-demo"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 5 6 6 6-6M6 13l6 6 6-6" /></svg><span><b>{t('DEMOTION ZONE')}</b> <span class="zs">{t('Work harder to stay here!')}</span></span></li>{/if}
						<li>
							<a class="row" class:me={u.id === me} class:after-podium={tab === 'league' && rank === 4} href={`/profile-details/${encodeURIComponent(u.id)}`} data-testid="lb-row">
								<span class="rank" data-testid="lb-rank" data-trophy={rank <= 3 ? rank : undefined}>
									{#if rank <= 3}<svg viewBox="0 0 24 24" width="26" height="26" fill={TROPHY[rank - 1]} aria-hidden="true"><path d="M7 3h10v5a5 5 0 0 1-10 0V3ZM7 5H3v2a4 4 0 0 0 4 4M17 5h4v2a4 4 0 0 1-4 4M12 13v4M8 21h8l-1-4H9l-1 4Z" stroke="#0000004d" stroke-width="1" stroke-linejoin="round" /></svg><span class="sr">{rank}</span>{:else}#{rank}{/if}
								</span>
								<span class="avatar">{#if u.photoUrl}<img src={u.photoUrl} alt="" width="40" height="40" loading="lazy" />{:else}{(u.displayName[0] ?? '?').toUpperCase()}{/if}</span>
								<span class="who"><span class="nm"><b>{u.displayName}</b><span class="flag" aria-hidden="true">{languageFlag(u.currentLanguage)}</span></span><span class="sub"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" class="fire" aria-hidden="true"><path d="M12 2c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.5 1 2 2 2-1-3 0-5 1-8Z" /></svg><span class="fire">{u.streakDays}</span><span class="bar" aria-hidden="true">|</span><span class="muted">{u.currentLanguage.toUpperCase()} {levelOf(u)}</span></span></span>
								<span class="xp"><b>{u.xp}</b><small>XP</small></span>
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
		display: flex;
		gap: var(--space-4);
		align-items: center;
		padding: var(--space-6);
		color: #fff;
		background: linear-gradient(135deg, var(--lb), color-mix(in srgb, var(--lp) 40%, var(--lb)));
		border-radius: 1.75rem;
		box-shadow: 0 0 20px color-mix(in srgb, var(--lg) 20%, transparent);
	}
	.emoji {
		font-size: 3rem;
		line-height: 1;
	}
	.lname {
		display: grid;
		flex: 1;
	}
	.lname b {
		font-size: 1.25rem;
		letter-spacing: 0.125em;
		color: var(--lp);
		text-transform: uppercase;
	}
	.lsub {
		font-size: 0.75rem;
		color: rgb(255 255 255 / 0.8);
	}
	.pips {
		display: grid;
		gap: 4px;
		justify-items: center;
	}
	.pips i {
		inline-size: 8px;
		block-size: 8px;
		background: rgb(255 255 255 / 0.3);
		border-radius: 4px;
	}
	.pips i.cur {
		block-size: 15px;
		background: var(--lp);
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
		display: grid;
		place-items: center;
		min-inline-size: 2rem;
		font-size: 0.875rem;
		font-weight: 800;
		color: var(--c-muted);
		text-align: center;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.nm {
		display: flex;
		gap: 6px;
		align-items: center;
		min-inline-size: 0;
	}
	.flag {
		font-size: 0.875rem;
	}
	.sub {
		display: flex;
		gap: 6px;
		align-items: center;
		font-size: 0.75rem;
	}
	.fire {
		font-weight: 700;
		color: color-mix(in srgb, #ea580c 70%, var(--c-text));
	}
	.bar {
		opacity: 0.4;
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
		display: grid;
		justify-items: end;
		white-space: nowrap;
	}
	.xp b {
		font-size: 1rem;
	}
	.xp small {
		font-size: 0.625rem;
		font-weight: 700;
		color: var(--c-muted);
	}
	.zone {
		display: flex;
		gap: 10px;
		align-items: center;
		padding: var(--space-3);
		font-size: 0.6875rem;
		border: 1px solid;
		border-radius: var(--radius);
	}
	.zone b {
		letter-spacing: 0.1em;
	}
	.zs {
		display: block;
		color: var(--c-muted);
	}
	.zone.up {
		color: color-mix(in srgb, var(--c-known) 65%, var(--c-text));
		background: rgb(21 128 61 / 0.08);
		border-color: rgb(21 128 61 / 0.3);
	}
	.zone.down {
		color: color-mix(in srgb, var(--c-error) 65%, var(--c-text));
		background: rgb(185 28 28 / 0.07);
		border-color: rgb(185 28 28 / 0.3);
	}
	.after-podium {
		margin-block-start: var(--space-2);
	}
</style>
