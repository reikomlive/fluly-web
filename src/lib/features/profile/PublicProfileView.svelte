<script lang="ts">
	// Another person's profile (ProfileDetailsScreen). Only the whitelisted PublicProfile fields are rendered:
	// never the email or the stored position, although the Firestore rules allow reading them.
	import { languageFlag } from '$lib/domain/flags';
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { languageChips, publicProfile, type PublicProfile } from '$lib/domain/profile';
	import { isFollowing } from '$lib/domain/safety';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import SafetyMenu from '../safety/SafetyMenu.svelte';

	let { userId }: { userId: string } = $props();
	const t = i18n.t;
	let profile = $state<PublicProfile | null>(null);
	let status = $state<'loading' | 'ready' | 'missing'>('loading');
	let signIn = $state(false);
	let followDelta = $state(0);
	let photoFailed = $state(false);
	let followError = $state('');
	const me = $derived(session.user?.uid ?? '');
	const own = $derived(!!me && me === userId);
	const following = $derived(isFollowing(session.profile?.doc, userId));
	const chips = $derived(profile ? languageChips(profile) : []);
	const nameOf = (c: string) => AVAILABLE_LANGUAGES.find(([k]) => k === c.toLowerCase())?.[1] ?? c;

	$effect(() => {
		const id = userId;
		status = 'loading';
		followDelta = 0;
		followError = '';
		photoFailed = false;
		void (async () => {
			const doc = await Promise.race([(await getBackend()).getUserDoc(id), new Promise<null>((r) => setTimeout(() => r(null), 10_000))]);
			if (doc) {
				profile = publicProfile(id, doc);
				status = 'ready';
			} else status = 'missing';
		})();
	});

	// UserService.followUser / unfollowUser through setFollow: the local list changes first and is restored when the write fails.
	async function toggleFollow() {
		if (!me) return void (signIn = true);
		const on = !following;
		const list = Array.isArray(session.profile?.doc.following) ? (session.profile!.doc.following as string[]) : [];
		session.mergeProfileDoc({ following: on ? [...list.filter((x) => x !== userId), userId] : list.filter((x) => x !== userId) });
		followDelta += on ? 1 : -1;
		followError = '';
		try {
			await (await getBackend()).setFollow(me, userId, on);
		} catch {
			session.mergeProfileDoc({ following: list });
			followDelta += on ? -1 : 1;
			followError = t('Could not update follow. Please try again.');
		}
	}
</script>

<section class="p" aria-labelledby="pp-h">
	{#if status === 'loading'}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else if status === 'missing' || !profile}
		<h1 id="pp-h">{t('This profile is unavailable.')}</h1>
		<p><a href="/home">{t('Go Home')}</a></p>
	{:else}
		<header class="hero" data-testid="pp-hero">
			{#if profile.photoUrl && !photoFailed}
				<img class="cover" src={profile.photoUrl} alt="" width="800" height="520" referrerpolicy="no-referrer" onerror={() => (photoFailed = true)} data-testid="pp-cover" />
			{:else}
				<span class="cover blank" aria-hidden="true" data-testid="pp-cover-blank">{profile.displayName.slice(0, 1).toUpperCase()}</span>
			{/if}
			<span class="scrim" aria-hidden="true"></span>
			{#if !own}<div class="menu"><SafetyMenu {userId} userName={profile.displayName} /></div>{/if}
			<h1 id="pp-h" data-testid="pp-name">{profile.displayName}</h1>
		</header>
		{#if profile.username}<p class="muted" data-testid="pp-username">@{profile.username}</p>{/if}
		{#if profile.isOnline || profile.isNew}
			<p class="badges">
				{#if profile.isOnline}<span class="badge online" data-testid="pp-online">{t('Online')}</span>{/if}
				{#if profile.isNew}<span class="badge new" data-testid="pp-new">{t('New')}</span>{/if}
			</p>
		{/if}
		{#if !own}
			<div class="actions" data-testid="pp-actions">
				<Button variant={following ? 'quiet' : 'primary'} class="wide" onclick={toggleFollow} aria-pressed={following} data-testid="pp-follow">{following ? t('Following') : t('Follow')}</Button>
				{#if me}
					<a class="btn primary wide" href={`/inbox?with=${encodeURIComponent(userId)}`} data-testid="pp-message">{t('Message')}</a>
				{:else}
					<Button variant="primary" class="wide" onclick={() => (signIn = true)} data-testid="pp-message">{t('Message')}</Button>
				{/if}
			</div>
			{#if followError}<p role="alert" class="err" data-testid="pp-follow-error">{followError}</p>{/if}
		{/if}
		<dl class="stats" data-testid="pp-stats">
			<div class="st">
				<dt>XP</dt>
				<dd><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" style="color: var(--c-gold)" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" /></svg><span data-testid="pp-xp">{profile.xp}</span></dd>
			</div>
			<div class="st">
				<dt>{t('Streak')}</dt>
				<dd><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" style="color: #ea580c" aria-hidden="true"><path d="M12 2c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.5 1 2 2 2-1-3 0-5 1-8Z" /></svg><span data-testid="pp-streak">{profile.streakDays}</span></dd>
			</div>
			<div class="st">
				<dt>{t('Lessons')}</dt>
				<dd><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="var(--c-accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5ZM4 19a2 2 0 0 1 2-2h13" /></svg><span data-testid="pp-lessons">{profile.lessonsCompleted}</span></dd>
			</div>
		</dl>
		<dl class="social">
			<div><dt>{t('Followers')}</dt><dd data-testid="pp-followers">{Math.max(0, profile.followers + followDelta)}</dd></div>
			<div><dt>{t('Following')}</dt><dd>{profile.following}</dd></div>
		</dl>
		{#if profile.location}<p class="muted" data-testid="pp-location">📍 {profile.location}</p>{/if}
		<h2>{t('About Me')}</h2>
		<p class:muted={!profile.bio} data-testid="pp-bio">{profile.bio ?? t('No bio provided.')}</p>
		{#if chips.length}
			<h2>{t('Languages')}</h2>
			<ul class="chips" data-testid="pp-langs">
				{#each chips as c (c.kind + c.code)}
					<li data-testid={`pp-lang-${c.kind}`}><small>{c.kind === 'native' ? t('Native') : t('Learns')}</small> <span aria-hidden="true">{languageFlag(c.code)}</span> {nameOf(c.code)}{#if c.level} <b class="level">{c.level}</b>{/if}</li>
				{/each}
			</ul>
		{/if}
		{#if profile.topics.length}
			<h2>{t('Interests')}</h2>
			<ul class="chips">{#each profile.topics as topic (topic)}<li>{topic}</li>{/each}</ul>
		{/if}
		<div class="refs-h">
			<h2>{t('References')}</h2>
			{#if profile.references.length}<span class="count" data-testid="pp-ref-count">{profile.references.length}</span>{/if}
		</div>
		{#if profile.references.length}
			<ul class="refs" data-testid="pp-refs">
				{#each profile.references as r, i (i)}
					<li>
						<blockquote>&ldquo;{r.text}&rdquo;</blockquote>
						<p class="author"><Avatar name={r.authorName} src={r.authorPhotoUrl} size={24} /><span>{r.authorName}</span><span class="star" aria-hidden="true">★</span></p>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="muted" data-testid="pp-refs-empty">{t('No references yet.')}</p>
		{/if}
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.p {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 44rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	/* ProfileDetailsScreen hero: a 260px photo banner (brand gradient without one) with a scrim and the name at its foot. */
	.hero {
		position: relative;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		block-size: 16.25rem;
		overflow: hidden;
		background: linear-gradient(#1e1b4b, #5b52f0);
		border-radius: var(--radius-lg);
	}
	.cover {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
	.cover.blank {
		display: grid;
		place-items: center;
		font-size: 6rem;
		font-weight: 800;
		color: rgb(255 255 255 / 0.35);
	}
	.scrim {
		position: absolute;
		inset: 0;
		background: linear-gradient(transparent 45%, rgb(17 14 56 / 0.88));
	}
	.hero h1 {
		position: relative;
		max-inline-size: 100%;
		padding: var(--space-4);
		font-size: 1.5rem;
		font-weight: 900;
		color: #fff;
		text-align: center;
		overflow-wrap: anywhere;
	}
	.menu {
		position: absolute;
		inset-block-start: var(--space-3);
		inset-inline-end: var(--space-3);
		background: var(--c-surface);
		border-radius: 999px;
		box-shadow: var(--c-shadow);
	}
	.actions {
		display: grid;
		gap: var(--space-3);
	}
	.actions a {
		text-decoration: none;
	}
	.actions :global(.wide) {
		inline-size: 100%;
		min-block-size: 3rem;
		font-size: 1rem;
		font-weight: 800;
		border-radius: 0.875rem;
	}
	.actions :global(.wide.quiet) {
		background: var(--c-surface);
		border: 1.5px solid var(--c-border);
	}
	.err {
		margin: 0;
		color: var(--c-error);
	}
	h1,
	h2,
	.muted {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
	}
	.badges {
		display: flex;
		gap: var(--space-2);
		margin: var(--space-1) 0 0;
	}
	.badge {
		padding: 2px var(--space-2);
		border: 1px solid currentColor;
		border-radius: 6px;
		font-size: 0.6875rem;
		font-weight: 800;
		letter-spacing: 0.05em;
		text-transform: uppercase;
	}
	.badge {
		border-radius: 6px;
	}
	.online {
		color: color-mix(in srgb, #15803d 60%, var(--c-text));
		background: rgb(21 128 61 / 0.12);
	}
	.new {
		color: color-mix(in srgb, #0f766e 60%, var(--c-text));
		background: rgb(15 118 110 / 0.12);
	}
	.level {
		padding: 0 var(--space-1);
		border: 1px solid var(--c-border);
		border-radius: 6px;
		font-size: 0.6875rem;
	}
	.refs-h {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.count {
		padding: 2px var(--space-3);
		border-radius: 10px;
		background: var(--c-surface);
		font-weight: 800;
		font-size: 0.75rem;
	}
	.refs {
		display: grid;
		gap: var(--space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.refs li {
		padding: var(--space-4);
		border: 1px solid var(--c-border);
		border-radius: 16px;
		background: var(--c-surface);
	}
	blockquote {
		margin: 0 0 var(--space-3);
		font-style: italic;
	}
	.author {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		margin: 0;
		font-weight: 700;
	}
	.star {
		margin-inline-start: auto;
		color: #b7791f;
	}
	.stats {
		display: flex;
		justify-content: space-around;
		margin: 0;
		padding: var(--space-4);
		background: var(--c-surface);
		border: 1.5px solid var(--c-border);
		border-radius: 1.25rem;
		box-shadow: var(--c-shadow);
	}
	.st {
		display: flex;
		flex-direction: column-reverse;
		gap: 3px;
		align-items: center;
		min-inline-size: 0;
	}
	.st + .st {
		padding-inline-start: var(--space-4);
		border-inline-start: 1px solid var(--c-border);
	}
	.stats dt {
		color: var(--c-muted);
		font-size: 0.6875rem;
		font-weight: 600;
	}
	.stats dd {
		display: flex;
		gap: 4px;
		align-items: center;
		margin: 0;
		font-size: 1.0625rem;
		font-weight: 900;
	}
	.social {
		display: flex;
		gap: var(--space-6);
		justify-content: center;
		margin: 0;
	}
	.social div {
		display: flex;
		gap: var(--space-2);
		align-items: baseline;
	}
	.social dt {
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.social dd {
		margin: 0;
		font-weight: 800;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.chips li {
		padding: var(--space-1) var(--space-3);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		background: var(--c-surface);
	}
</style>
