<script lang="ts">
	// Another person's profile (ProfileDetailsScreen). Only the whitelisted PublicProfile fields are rendered:
	// never email or location, although the Firestore rules allow reading them.
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { publicProfile, type PublicProfile } from '$lib/domain/profile';
	import { isFollowing } from '$lib/domain/safety';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import SafetyMenu from '../safety/SafetyMenu.svelte';

	let { userId }: { userId: string } = $props();
	const t = i18n.t;
	let profile = $state<PublicProfile | null>(null);
	let status = $state<'loading' | 'ready' | 'missing'>('loading');
	let signIn = $state(false);
	let followDelta = $state(0);
	let followError = $state('');
	const me = $derived(session.user?.uid ?? '');
	const own = $derived(!!me && me === userId);
	const following = $derived(isFollowing(session.profile?.doc, userId));
	const nameOf = (c: string) => AVAILABLE_LANGUAGES.find(([k]) => k === c.toLowerCase())?.[1] ?? c;

	$effect(() => {
		const id = userId;
		status = 'loading';
		followDelta = 0;
		followError = '';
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
		<header>
			{#if profile.photoUrl}
				<img src={profile.photoUrl} alt="" width="96" height="96" referrerpolicy="no-referrer" />
			{:else}
				<span class="avatar" aria-hidden="true">{profile.displayName.slice(0, 1).toUpperCase()}</span>
			{/if}
			<div>
				<h1 id="pp-h" data-testid="pp-name">{profile.displayName}</h1>
				{#if profile.username}<p class="muted">@{profile.username}</p>{/if}
			</div>
		</header>
		{#if !own}
			<div class="actions" data-testid="pp-actions">
				<Button variant={following ? 'quiet' : 'primary'} onclick={toggleFollow} aria-pressed={following} data-testid="pp-follow">{following ? t('Following') : t('Follow')}</Button>
				{#if me}
					<a class="btn" href={`/inbox?with=${encodeURIComponent(userId)}`} data-testid="pp-message">{t('Message')}</a>
				{:else}
					<Button onclick={() => (signIn = true)} data-testid="pp-message">{t('Message')}</Button>
				{/if}
				<SafetyMenu {userId} userName={profile.displayName} />
			</div>
			{#if followError}<p role="alert" class="err" data-testid="pp-follow-error">{followError}</p>{/if}
		{/if}
		{#if profile.bio}<p data-testid="pp-bio">{profile.bio}</p>{/if}
		<dl class="stats">
			<div><dt>XP</dt><dd data-testid="pp-xp">{profile.xp}</dd></div>
			<div><dt>{t('Streak')}</dt><dd data-testid="pp-streak">{profile.streakDays}</dd></div>
			<div><dt>{t('Followers')}</dt><dd data-testid="pp-followers">{Math.max(0, profile.followers + followDelta)}</dd></div>
			<div><dt>{t('Following')}</dt><dd>{profile.following}</dd></div>
		</dl>
		{#if profile.targetLanguages.length}
			<h2>{t('Learning')}</h2>
			<ul class="chips" data-testid="pp-langs">
				{#each profile.targetLanguages as l (l)}<li>{nameOf(l)}{#if profile.languageLevels[l]} &middot; {profile.languageLevels[l]}{/if}</li>{/each}
			</ul>
		{/if}
		{#if profile.topics.length}
			<h2>{t('Interests')}</h2>
			<ul class="chips">{#each profile.topics as topic (topic)}<li>{topic}</li>{/each}</ul>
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
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
	}
	.actions a {
		text-decoration: none;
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
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(6rem, 1fr));
		gap: var(--space-3);
		margin: 0;
	}
	.stats dt {
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.stats dd {
		margin: 0;
		font-size: 1.5rem;
		font-weight: 700;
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
