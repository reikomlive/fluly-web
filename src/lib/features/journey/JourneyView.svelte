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
	import Modal from '$lib/ui/Modal.svelte';
	import RewardChest from './RewardChest.svelte';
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
	let detail = $state<string | null>(null);

	// QuestData icon and colour per quest (journey_screen _buildQuests): school, fire and bolt icons; blueAccent, deepOrangeAccent, amber.
	const QUEST_LOOK: Record<string, { path: string; color: string }> = {
		vocabulary: { path: 'M22 10 12 5 2 10l10 5 10-5ZM6 12v5c3 2.5 9 2.5 12 0v-5', color: '#448aff' },
		streak: { path: 'M12 2c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.5 1 2 2 2-1-3 0-5 1-8Z', color: '#ff6e40' },
		xp_milestone: { path: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z', color: '#ffc107' }
	};
	const look = (id: string) => QUEST_LOOK[id] ?? QUEST_LOOK.xp_milestone;
	let dialog = $state<{ close(): void } | undefined>();

	const doc = $derived(session.profile?.doc ?? {});
	const me = $derived(session.user?.uid ?? '');
	const num = (k: string) => (typeof doc[k] === 'number' ? (doc[k] as number) : 0);
	const language = $derived(session.profile?.currentLanguage ?? '');
	const wordsThisWeek = $derived(items.filter((v) => v.status > 0 && v.language === language && v.learnedAt !== null && v.learnedAt.getTime() > Date.now() - 7 * 86400000).length);
	const quests = $derived(weeklyQuests({ wordsThisWeek, streakDays: num('streakDays'), xp: num('xp') }));
	const detailQuest = $derived(quests.find((q) => q.id === detail) ?? null);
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
			<p class="pills"><span class="pill" class:risk={!practicedToday} data-testid="jr-streak" data-at-risk={!practicedToday}><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.5 1 2 2 2-1-3 0-5 1-8Z" /></svg> <span class="sl">{t('{count}-day streak', { count: num('streakDays') })}</span>{#if !practicedToday}<span class="warnline" data-testid="jr-streak-risk">⚠️ {t('Practice needed!')}</span>{/if}</span> <span class="pill" data-testid="jr-xp">⚡ {num('xp')} XP</span></p>
			<p class="cta">
				<a class="hero-btn solid" href="/progress" data-testid="jr-stats"><span aria-hidden="true">📊</span>{t('See Full Stats')}</a>
				<a class="hero-btn glass" href="/leaderboard" data-testid="jr-leaderboard"><span aria-hidden="true">🏆</span>{t('Leaderboard')}</a>
			</p>
		</header>

		<details class="quests" data-testid="jr-quests">
			<summary><b>{t('OPTIONAL CHALLENGES')}</b> <span class="muted">{t('Extra goals if you want them')}</span></summary>
			<ul>
				{#each quests as qu (qu.id)}
					{@const done = qu.current >= qu.total}
					{@const pct = Math.min(100, Math.max(0, (qu.current / qu.total) * 100))}
					<li data-testid={`jr-quest-${qu.id}`} data-done={done}>
						<button type="button" class="quest" onclick={() => (detail = qu.id)} data-testid={`jr-quest-open-${qu.id}`} aria-haspopup="dialog">
							<span class="qbody">
								<span class="qtitle">
									<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke={look(qu.id).color} stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-testid={`jr-quest-icon-${qu.id}`}><path d={look(qu.id).path} /></svg>
									<b>{t(qu.label)}</b>
								</span>
								<span class="rail" role="progressbar" aria-label={t(qu.label)} aria-valuemin="0" aria-valuemax={qu.total} aria-valuenow={Math.min(qu.current, qu.total)}><span class="fill" style:inline-size={`${pct}%`} style:background={done ? 'var(--c-known)' : look(qu.id).color}></span></span>
								<span class="count">{qu.current}/{qu.total}</span>
							</span>
							<RewardChest {done} xp={qu.xp} testid={`jr-chest-${qu.id}`} />
						</button>
					</li>
				{/each}
			</ul>
		</details>

		{#if detailQuest}
			{@const q = detailQuest}
			{@const pct = Math.min(100, Math.max(0, (q.current / q.total) * 100))}
			<Modal bind:this={dialog} title={t(q.label)} onclose={() => (detail = null)} testid="jr-quest-dialog">
				<div class="qd">
					<span class="qd-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d={look(q.id).path} /></svg></span>
					<p class="qd-desc">{t(q.description)}</p>
					<div class="qd-row"><span class="qd-k">{t('Progress')}</span><span><b data-testid="jr-quest-dialog-count">{q.current}</b><span class="muted"> / {q.total}</span></span></div>
					<span class="rail big" role="progressbar" aria-label={t('Progress')} aria-valuemin="0" aria-valuemax={q.total} aria-valuenow={Math.min(q.current, q.total)}><span class="fill grad" style:inline-size={`${pct}%`}></span></span>
					<div class="qd-reward">
						<span class="qd-chest"><svg viewBox="0 0 100 100" width="32" height="32" aria-hidden="true"><rect x="5" y="52" width="90" height="45" rx="8" fill="#7C3AED" /><rect x="5" y="60" width="90" height="9" fill="#D97706" /><g transform="rotate(-15,50,6)"><rect x="2" y="6" width="96" height="38" rx="8" fill="#9333EA" /></g><g fill="#FCD34D" stroke="#D97706" stroke-width="1.5"><circle cx="34" cy="50" r="7" /><circle cx="50" cy="44" r="8" /><circle cx="66" cy="50" r="7" /></g></svg></span>
						<span class="qd-rt"><span class="qd-k">{t('Reward')}</span><b>{t('Completion Bonus')}</b></span>
						<b class="qd-xp" data-testid="jr-quest-dialog-xp">+{q.xp} XP</b>
					</div>
					<Button variant="primary" onclick={() => dialog?.close()} data-testid="jr-quest-dialog-ok">{t('Got it!')}</Button>
				</div>
			</Modal>
		{/if}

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
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.pill.risk {
		background: rgb(239 68 68 / 0.28);
		border: 1px solid rgb(254 202 202 / 0.7);
	}
	.pill svg {
		vertical-align: -2px;
		color: #fcd34d;
	}
	.pill.risk svg {
		color: #fecaca;
	}
	.warnline {
		display: block;
		font-size: 0.6875rem;
		font-weight: 700;
	}
	.quest {
		display: flex;
		inline-size: 100%;
		gap: var(--space-3);
		align-items: center;
		padding: 0;
		font: inherit;
		color: inherit;
		text-align: start;
		background: none;
		border: 0;
		border-radius: var(--radius);
		cursor: pointer;
	}
	.quest:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 4px;
	}
	.qbody {
		display: grid;
		flex: 1;
		gap: var(--space-2);
		min-inline-size: 0;
	}
	.qtitle {
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}
	.rail {
		display: block;
		block-size: 0.5rem;
		overflow: hidden;
		background: var(--c-accent-soft);
		border-radius: 8px;
	}
	.rail.big {
		block-size: 0.875rem;
		border-radius: 10px;
	}
	.fill {
		display: block;
		block-size: 100%;
		border-radius: inherit;
		transition: inline-size var(--duration-base) var(--ease-out);
	}
	.fill.grad {
		background: linear-gradient(90deg, #5b52f0, #6366f1);
	}
	:global(:root[data-reduce-motion='true']) .fill {
		transition: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.fill {
			transition: none;
		}
	}
	.count {
		font-size: 0.6875rem;
		font-weight: 900;
		color: var(--c-muted);
	}
	.qd {
		display: grid;
		gap: var(--space-3);
		justify-items: center;
		text-align: center;
	}
	.qd-icon {
		display: grid;
		place-items: center;
		padding: var(--space-4);
		background: linear-gradient(135deg, #7c6fff, #5b52f0);
		border-radius: 50%;
		box-shadow: 0 8px 20px rgb(91 82 240 / 0.4);
	}
	.qd-desc {
		color: var(--c-muted);
		line-height: 1.5;
	}
	.qd-row {
		display: flex;
		justify-content: space-between;
		inline-size: 100%;
	}
	.qd-k {
		font-size: 0.6875rem;
		font-weight: 900;
		letter-spacing: 0.1em;
		color: var(--c-muted);
		text-transform: uppercase;
	}
	.qd .rail {
		inline-size: 100%;
	}
	.qd-reward {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		inline-size: 100%;
		padding: var(--space-3);
		text-align: start;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
	}
	.qd-chest {
		padding: var(--space-2);
		background: var(--c-gold-soft);
		border-radius: 12px;
	}
	.qd-rt {
		display: grid;
		flex: 1;
	}
	.qd-xp {
		font-size: 1.125rem;
		color: var(--c-gold);
	}
	.qd :global(.btn) {
		inline-size: 100%;
		min-block-size: 3rem;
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
