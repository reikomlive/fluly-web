<script lang="ts">
	// /journey: JourneyScreen. Signed in: greeting and streak, weekly quests, activity of the people you follow and recommended learners
	// (public cards only). Guest: the progress kept on this device.
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { guestStreakDays, readJournal } from '$lib/domain/guest';
	import { greeting, rankCandidates, recommendationReason, streakStatusLabel, weeklyQuests, type Learner, type PublicUserCard } from '$lib/domain/social';
	import type { VocabularyItem } from '$lib/domain/vocabulary';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import { localDateKey } from '$lib/domain/usage';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import { loadVocabulary } from '../vocab/vocabulary-service';

	void AVAILABLE_LANGUAGES;
	const t = i18n.t;
	let items = $state.raw<VocabularyItem[]>([]);
	let friends = $state.raw<PublicUserCard[]>([]);
	let candidates = $state.raw<PublicUserCard[]>([]);
	let following = $state<string[]>([]);
	let followError = $state('');
	let signIn = $state(false);
	let loadedFor = '';

	const doc = $derived(session.profile?.doc ?? {});
	const me = $derived(session.user?.uid ?? '');
	const num = (k: string) => (typeof doc[k] === 'number' ? (doc[k] as number) : 0);
	const language = $derived(session.profile?.currentLanguage ?? '');
	const wordsThisWeek = $derived(items.filter((v) => v.status > 0 && v.language === language && v.learnedAt !== null && v.learnedAt.getTime() > Date.now() - 7 * 86400000).length);
	const quests = $derived(weeklyQuests({ wordsThisWeek, streakDays: num('streakDays'), xp: num('xp') }));
	const learner = $derived<Learner>({ id: me, currentLanguage: language, nativeLanguage: session.profile?.nativeLanguage ?? '', topics: session.profile?.topics ?? [], lessonsCompleted: num('lessonsCompleted') });
	const ranked = $derived(rankCandidates(learner, candidates));
	const practicedToday = $derived.by(() => {
		const t0 = typeof (doc.lastLoginDate as { seconds?: number } | undefined)?.seconds === 'number' ? (doc.lastLoginDate as { seconds: number }).seconds * 1000 : null;
		return t0 !== null && localDateKey(new Date(t0)) === localDateKey();
	});
	const guest = $derived.by(() => {
		if (session.status !== 'guest') return null;
		const prefs = browserPrefs();
		const j = readJournal(prefs);
		const tapDate = prefs.getString('guest_tap_date');
		return {
			lessonsOpened: Object.keys(j.lessons).length,
			lessonsCompleted: Object.values(j.lessons).filter((l) => l.completed === true).length,
			wordsSaved: Object.keys(j.words).length,
			xp: typeof j.xp === 'number' ? j.xp : 0,
			taps: tapDate === localDateKey() ? (prefs.getInt('guest_tap_count') ?? 0) : 0,
			streak: guestStreakDays(prefs)
		};
	});

	$effect(() => {
		if (session.status !== 'signed-in' || !me || loadedFor === me) return;
		loadedFor = me;
		following = Array.isArray(doc.following) ? (doc.following as unknown[]).map(String) : [];
		void (async () => {
			const backend = await getBackend();
			items = await loadVocabulary(backend, me).catch(() => []);
			friends = following.length > 0 ? await backend.getPublicUsers(following.slice(0, 10)).catch(() => []) : [];
			candidates = await backend.suggestUsers(me, 40).catch(() => []);
		})();
	});

	async function toggleFollow(id: string) {
		const on = !following.includes(id);
		// Optimistic, as AuthFollowUser: the local list changes first and a failed write is not rolled back by Flutter. The web tells the person.
		following = on ? [...following, id] : following.filter((x) => x !== id);
		followError = '';
		try {
			await (await getBackend()).setFollow(me, id, on);
		} catch {
			following = on ? following.filter((x) => x !== id) : [...following, id];
			followError = t('Could not update follow. Please try again.');
		}
	}
	const reasonText = (c: PublicUserCard) => {
		const r = recommendationReason(learner, c);
		return r === 'native' ? t('Native Speaker') : r === 'learning' ? t('Also learning {language}', { language }) : t('Shared Interests');
	};
</script>

<section class="jr" aria-labelledby="jr-h">
	{#if session.status === 'guest' && guest}
		<h1 id="jr-h">{t('Your Journey')}</h1>
		<p class="warn" data-testid="jr-guest-warning">{t('This progress is stored only on this device. Log in to save this progress before clearing app data or switching devices.')}</p>
		<h2>{t('LOCAL GUEST PROGRESS')}</h2>
		{#if guest.lessonsOpened + guest.wordsSaved + guest.xp + guest.taps === 0}
			<p class="muted" data-testid="jr-guest-empty">{t('No local guest progress yet. Open a lesson, tap words, or save meanings to start filling this in.')}</p>
		{:else}
			<dl class="grid" data-testid="jr-guest-stats">
				<div><dt>{t('Lessons opened')}</dt><dd data-testid="jr-g-opened">{guest.lessonsOpened}</dd></div>
				<div><dt>{t('Lessons completed')}</dt><dd data-testid="jr-g-completed">{guest.lessonsCompleted}</dd></div>
				<div><dt>{t('Words saved')}</dt><dd data-testid="jr-g-words">{guest.wordsSaved}</dd></div>
				<div><dt>{t('Word taps today')}</dt><dd data-testid="jr-g-taps">{guest.taps}</dd></div>
				<div><dt>{t('XP')}</dt><dd data-testid="jr-g-xp">{guest.xp}</dd></div>
				<div><dt>{t('Streak')}</dt><dd data-testid="jr-g-streak">{guest.streak}</dd></div>
			</dl>
		{/if}
		<Button variant="primary" onclick={() => (signIn = true)}>{t('Log in')}</Button>
	{:else if session.status !== 'signed-in'}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else}
		<header class="hero">
			<h1 id="jr-h">{t('Your Journey')}</h1>
			<p data-testid="jr-greeting">{greeting(session.profile?.displayName ?? '', new Date().getHours())}</p>
			<p class="small" data-testid="jr-streak-label">{streakStatusLabel(num('streakDays'), practicedToday, new Date())}</p>
			<p class="pills"><span class="pill" data-testid="jr-streak">🔥 {num('streakDays')}</span> <span class="pill" data-testid="jr-xp">⚡ {num('xp')} XP</span></p>
			<p class="cta">
				<a class="hero-btn solid" href="/progress" data-testid="jr-stats"><span aria-hidden="true">📊</span>{t('See Full Stats')}</a>
				<a class="hero-btn glass" href="/leaderboard" data-testid="jr-leaderboard"><span aria-hidden="true">🏆</span>{t('Leaderboard')}</a>
			</p>
		</header>

		<details class="quests" data-testid="jr-quests">
			<summary><b>{t('OPTIONAL CHALLENGES')}</b> <span class="muted">{t('Extra goals if you want them')}</span></summary>
			<ul>
				{#each quests as qu (qu.id)}
					<li data-testid={`jr-quest-${qu.id}`}>
						<b>{t(qu.label)}</b>
						<span class="muted">{qu.current}/{qu.total}</span>
						<progress max={qu.total} value={qu.current} aria-label={t(qu.label)}></progress>
						<span class="small muted">{t(qu.description)}</span>
					</li>
				{/each}
			</ul>
		</details>

		{#if following.length > 0}
			<h2>{t('FRIEND ACTIVITY')}</h2>
			<ul class="circles" data-testid="jr-friends">
				{#each friends as f (f.id)}
					<li><a href={`/profile-details/${encodeURIComponent(f.id)}`} data-testid="jr-friend"><span class="avatar">{#if f.photoUrl}<img src={f.photoUrl} alt="" width="56" height="56" loading="lazy" />{:else}{(f.displayName[0] ?? '?').toUpperCase()}{/if}</span><span class="n">{f.displayName.split(' ')[0]}</span></a></li>
				{/each}
			</ul>
		{/if}

		{#if ranked.length > 0}
			<h2>{t('RECOMMENDED FOR YOU')}</h2>
			<ul class="circles" data-testid="jr-recommended">
				{#each ranked as c (c.id)}
					<li class="rec">
						<a href={`/profile-details/${encodeURIComponent(c.id)}`} data-testid="jr-rec"><span class="avatar">{#if c.photoUrl}<img src={c.photoUrl} alt="" width="56" height="56" loading="lazy" />{:else}{(c.displayName[0] ?? '?').toUpperCase()}{/if}</span><span class="n">{c.displayName.split(' ')[0]}</span></a>
						<span class="small muted">{reasonText(c)}</span>
						<Button variant={following.includes(c.id) ? 'quiet' : 'primary'} onclick={() => toggleFollow(c.id)} data-testid="jr-follow" aria-pressed={following.includes(c.id)}>{following.includes(c.id) ? t('Following') : t('Follow')}</Button>
					</li>
				{/each}
			</ul>
			{#if followError}<p role="alert" class="err" data-testid="jr-follow-error">{followError}</p>{/if}
		{/if}
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.jr {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 48rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2,
	p,
	dl {
		margin: 0;
	}
	h2 {
		font-size: 0.8125rem;
		letter-spacing: 0.06em;
		color: var(--c-muted);
	}
	.muted {
		color: var(--c-muted);
	}
	.small {
		font-size: 0.8125rem;
	}
	.hero {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-4);
		color: #fff;
		background: linear-gradient(#1e1b4b, #6d28d9);
		border-radius: var(--radius);
	}
	.hero .small {
		opacity: 0.8;
	}
	.pill {
		display: inline-block;
		padding: var(--space-1) var(--space-3);
		font-weight: 800;
		background: rgb(255 255 255 / 0.18);
		border-radius: 999px;
	}
	/* The hero's own buttons: not the app's .btn, whose surface background would turn them white on white. */
	.cta {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-block-start: var(--space-2);
	}
	.hero-btn {
		display: inline-flex;
		gap: 0.5rem;
		align-items: center;
		min-block-size: 2.75rem;
		padding: 0 1.15rem;
		font-weight: 800;
		text-decoration: none;
		border-radius: 999px;
		transition: transform var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out), box-shadow var(--duration-base) var(--ease-out);
	}
	.hero-btn:hover {
		transform: translateY(-1px);
	}
	.hero-btn:active {
		transform: scale(0.98);
	}
	.hero-btn:focus-visible {
		outline: 3px solid #fcd34d;
		outline-offset: 2px;
	}
	.hero-btn.solid {
		color: #3b2a8f;
		background: #fff;
		box-shadow: 0 6px 18px rgb(17 16 42 / 0.3);
	}
	.hero-btn.solid:hover {
		box-shadow: 0 10px 24px rgb(17 16 42 / 0.38);
	}
	.hero-btn.glass {
		color: #fff;
		background: rgb(255 255 255 / 0.14);
		border: 1px solid rgb(255 255 255 / 0.45);
		backdrop-filter: blur(4px);
	}
	.hero-btn.glass:hover {
		background: rgb(255 255 255 / 0.24);
	}
	.warn {
		padding: var(--space-3);
		background: rgb(245 158 11 / 0.15);
		border-radius: var(--radius);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
		gap: var(--space-2);
	}
	.grid div {
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	dt {
		color: var(--c-muted);
		font-size: 0.8125rem;
	}
	dd {
		margin: 0;
		font-size: 1.25rem;
		font-weight: 800;
	}
	.quests ul {
		display: grid;
		gap: var(--space-3);
		margin: var(--space-3) 0 0;
		padding: 0;
		list-style: none;
	}
	.quests li {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.quests progress {
		inline-size: 100%;
	}
	.circles {
		display: flex;
		gap: var(--space-3);
		margin: 0;
		padding: 0 0 var(--space-2);
		overflow-x: auto;
		list-style: none;
	}
	.circles li {
		display: grid;
		justify-items: center;
		gap: var(--space-1);
		min-inline-size: 5.5rem;
	}
	.circles a {
		display: grid;
		justify-items: center;
		color: inherit;
		text-decoration: none;
	}
	.avatar {
		display: grid;
		place-items: center;
		inline-size: 3.5rem;
		block-size: 3.5rem;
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
	.err {
		color: var(--c-error);
	}
</style>
