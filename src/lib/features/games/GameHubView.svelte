<script lang="ts">
	// /game-hub: the games, quick match, challenging someone I follow, and incoming challenges.
	import { goto } from '$app/navigation';
	import { LEVELS } from '$lib/domain/games';
	import { getBackend } from '$lib/firebase/backend';
	import type { PublicUserCard } from '$lib/domain/social';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import GameLeaderboard from './GameLeaderboard.svelte';
	import { Lobby } from './lobby.svelte';
	import { myPlayerDoc } from './me';

	const t = i18n.t;
	const CODES = ['en', 'fr', 'es', 'de', 'it', 'pt', 'ar', 'ru', 'ja', 'ko', 'zh', 'tr', 'nl', 'pl', 'hi', 'vi', 'id'];
	const lobby = new Lobby();
	let mode = $state(false);
	let lang = $state('');
	let level = $state<string>('beginner');
	let friends = $state<PublicUserCard[] | null>(null);
	let picker = $state(false);
	let signIn = $state(false);
	let started = '';
	const name = (c: string) => new Intl.DisplayNames([i18n.locale ?? 'en'], { type: 'language' }).of(c) ?? c;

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

	function openMode() {
		if (session.status !== 'signed-in') return void (signIn = true);
		lang ||= session.profile?.currentLanguage ?? 'en';
		mode = true;
	}
	async function openPicker() {
		picker = true;
		friends = null;
		const ids = ((session.profile?.doc?.following as unknown[]) ?? []).filter((x): x is string => typeof x === 'string' && x !== session.user?.uid).slice(0, 30);
		friends = ids.length ? await (await getBackend()).getPublicUsers(ids).catch(() => []) : [];
	}
	function challenge(id: string) {
		const me = myPlayerDoc();
		picker = false;
		mode = false;
		if (me) void lobby.challenge(me, id, lang, level);
	}
	function quick() {
		const me = myPlayerDoc();
		mode = false;
		if (me) void lobby.quickMatch(me, lang, level);
	}
	function accept(i: number) {
		const me = myPlayerDoc();
		if (me) void lobby.accept(lobby.incoming[i], me);
	}
</script>

<section class="hub" aria-labelledby="gh-h">
	<h1 id="gh-h">{t('Game Hub')}</h1>
	{#if session.status === 'signed-in'}
		{#each lobby.incoming as c, i (c.challengeId)}
			<div class="banner" role="alert" data-testid="gh-incoming">
				<b>{t('{name} challenged you to a Word Duel', { name: c.fromDisplayName })}</b>
				<span class="row"><Button variant="primary" onclick={() => accept(i)} data-testid="gh-accept">{t('Accept')}</Button><Button variant="quiet" onclick={() => lobby.decline(c)} data-testid="gh-decline">{t('Decline')}</Button></span>
			</div>
		{/each}
		{#if lobby.status === 'waiting'}
			<div class="banner" role="status" data-testid="gh-waiting"><span>{t('Waiting for a response...')}</span><Button variant="quiet" onclick={() => lobby.cancelChallenge()}>{t('Cancel')}</Button></div>
		{/if}
		{#if lobby.status === 'matchmaking'}
			<div class="banner" role="status" data-testid="gh-searching"><span>{t('Searching for opponent...')}</span><Button variant="quiet" onclick={() => lobby.leaveQueue()} data-testid="gh-leave">{t('Cancel')}</Button></div>
		{/if}
		{#if lobby.error}<p role="alert" data-testid="gh-error">{t(lobby.error)}</p>{/if}
	{/if}
	<ul class="games">
		<li class="card">
			<h2>⚔️ {t('Word Duel')}</h2>
			<p class="muted">{t('Challenge a player. First to translate wins.')}</p>
			<Button variant="primary" onclick={openMode} data-testid="gh-duel">{t('Play')}</Button>
		</li>
		<li class="card">
			<h2>🏃 {t('Lingua Squash')}</h2>
			<p class="muted">{t('The Phonetic Run. Speak to squash obstacles!')}</p>
			<a class="play" href="/games/lingua-squash" data-testid="gh-squash">{t('Play')}</a>
		</li>
	</ul>
	<GameLeaderboard />
</section>

{#if mode}
	<Modal title={t('Word Duel')} onclose={() => (mode = false)} testid="gh-mode">
		<label>{t('Language')}<select bind:value={lang} data-testid="gh-lang">{#each CODES as c (c)}<option value={c}>{name(c)}</option>{/each}</select></label>
		<label>{t('Difficulty')}<select bind:value={level} data-testid="gh-level">{#each LEVELS as [v, label] (v)}<option value={v}>{t(label)}</option>{/each}</select></label>
		<div class="row"><Button onclick={openPicker} data-testid="gh-friend">{t('Challenge friend')}</Button><Button variant="primary" onclick={quick} data-testid="gh-quick">{t('Quick match')}</Button></div>
	</Modal>
{/if}
{#if picker}
	<Modal title={t('Choose someone to challenge')} onclose={() => (picker = false)} testid="gh-picker">
		{#if friends === null}
			<p class="muted" role="status">{t('Loading...')}</p>
		{:else if friends.length === 0}
			<p data-testid="gh-nofriends">{t('Follow learners to invite them to a Word Duel.')}</p>
			<a href="/people">{t('Find people')}</a>
		{:else}
			<ul class="list">{#each friends as f (f.id)}<li><button type="button" onclick={() => challenge(f.id)} data-testid="gh-pick">{f.displayName}</button></li>{/each}</ul>
		{/if}
	</Modal>
{/if}
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.hub {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 44rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2,
	p {
		margin: 0;
	}
	.games,
	.list {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card,
	.banner {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.muted {
		color: var(--c-muted);
	}
	label {
		display: grid;
		gap: var(--space-1);
		margin-block-end: var(--space-2);
	}
	select {
		padding: var(--space-2);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.play {
		justify-self: start;
		padding: var(--space-2) var(--space-4);
		color: #fff;
		text-decoration: none;
		background: var(--c-accent, #2e7d32);
		border-radius: var(--radius);
	}
	.list button {
		inline-size: 100%;
		min-block-size: 2.5rem;
		text-align: start;
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
</style>
