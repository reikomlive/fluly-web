<script lang="ts">
	// What the Smart Lesson Finder button opens (loaded on the first tap): the sheet with its input and result phases, the rotating tips and the
	// speaking nudge, with Flutter's timing (smart_lesson_fab.dart). When the local signal is thin (best score under 2), and for Deep Analysis, the
	// AI chooses among the candidates (web-tools action `lesson-analysis`); without a key or on any error the best local result is shown.
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import type { LessonCard } from '$lib/domain/card';
	import { dailyQueue, DEFAULT_DAILY_LIMIT, eligibleItemsForLanguage, MAX_DAILY_LIMIT, MIN_DAILY_LIMIT } from '$lib/domain/srs';
	import { adaptiveLevel, aiRecommendation, deepCandidates, MOODS, parseChoice, recommendPlan, toCandidates, type Reason, type Recommendation } from '$lib/domain/smart-recommender';
	import { NUDGE_COOLDOWN_MS, NUDGE_IDLE_DELAY_MS, NUDGE_PASS, NUDGE_XP, nextPronunciationCounters, nudgeWord, pickTip, TIP_DISMISS_COOLDOWN_MS, TIP_GLOBAL_COOLDOWN_MS, TIP_INITIAL_DELAY_MS, type Tip } from '$lib/domain/finder-tips';
	import { transcriptMatch, matchFeedback } from '$lib/domain/speaking';
	import { readDate } from '$lib/domain/streak-sync';
	import type { VocabularyItem } from '$lib/domain/vocabulary';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { webTools } from '../web-tools/web-tools';
	import { recognitionAvailable, type Listener } from '$lib/features/games/squash/speech';
	import type { Learner } from './learner.svelte';

	let {
		learner,
		cards,
		vocab,
		seen,
		inferredLevel,
		open = $bindable(false),
		moved,
		onreset,
		opener
	}: { learner: Learner; cards: readonly LessonCard[]; vocab: ReadonlyMap<string, VocabularyItem> | null; seen: ReadonlySet<string>; inferredLevel: string | null; open: boolean; moved: boolean; onreset: () => void; opener: () => HTMLElement } = $props();
	const t = i18n.t;
	const prefs = browserPrefs();

	// ---- the sheet -------------------------------------------------------------------------------------------------------------------
	let modal = $state<{ close(): void } | undefined>();
	let phase = $state<'input' | 'thinking' | 'result'>('input');
	let ticket = 0;
	let chip = $state<string | null>(null);
	let text = $state('');
	let result = $state<Recommendation | null>(null);
	let failed = $state(false);
	let heading = $state<HTMLElement | undefined>();
	let firstChip = $state<HTMLElement | undefined>();

	const level = $derived(adaptiveLevel({ inferredLevel, level: learner.level }));
	const mood = $derived(chip ?? text);

	/** One go: the local pick, then (thin signal, or Deep Analysis) the AI's choice among the candidates; any failure leaves the local pick. */
	async function find(deep = false) {
		const input = { level, topics: learner.rec.topics, mood: mood.trim().slice(0, 300), seen };
		const plan = recommendPlan(cards, learner.language, input);
		const mine = ++ticket;
		let r = plan.local;
		const asked = learner.signedIn && r !== null && (deep || plan.candidates !== null);
		if (asked) {
			phase = 'thinking';
			queueMicrotask(() => heading?.focus());
			const sent = deep ? deepCandidates(cards, learner.language) : (plan.candidates ?? []);
			const candidates = toCandidates(sent);
			try {
				const answer = candidates.length ? parseChoice(await webTools('lesson-analysis', { mood: input.mood, level: input.level, topics: input.topics.slice(0, 10).map((x) => x.slice(0, 40)), candidates }), candidates) : null;
				const ai = answer?.kind === 'choice' ? aiRecommendation(sent, answer) : null;
				if (ai) r = ai;
			} catch {
				// no AI this time: the local pick stands
			}
			if (mine !== ticket) return;
		}
		result = r;
		failed = r === null;
		phase = r ? 'result' : 'input';
		queueMicrotask(() => (r ? heading : firstChip)?.focus());
	}
	function again() {
		ticket++;
		phase = 'input';
		queueMicrotask(() => firstChip?.focus());
	}
	function start() {
		if (!result) return;
		const id = result.card.id;
		modal?.close();
		void goto(`/lesson/${encodeURIComponent(id)}`);
	}
	function reasonText(r: Reason): string {
		switch (r.kind) {
			case 'level':
				return t('Matches your current {level} level', { level: t(r.level === 'beginner' ? 'Beginner' : r.level === 'advanced' ? 'Advanced' : 'Intermediate') });
			case 'topic':
				return t('Aligns with your interest in {genre}', { genre: r.genre });
			case 'mood':
				return t('Fits your mood: {mood}', { mood: r.mood });
			case 'system':
				return t('Curated content for fast progress');
		}
	}
	const kindOf = (c: LessonCard) => (c.mediaKind === 'video' ? 'Video' : c.mediaKind === 'none' ? 'Reading' : 'Audio');

	// Closing the sheet starts the tip and nudge timers; opening cancels them (_closeOverlay and _openOverlay).
	let wasOpen = false;
	$effect(() => {
		const now = open;
		if (now && !wasOpen) {
			clearTimeout(tipTimer);
			clearTimeout(nudgeTimer);
			tip = null;
			nudge = null;
			stopListening();
		}
		if (!now && wasOpen) {
			ticket++;
			phase = 'input';
			chip = null;
			text = '';
			result = null;
			failed = false;
			scheduleTip();
			scheduleNudge();
		}
		wasOpen = now;
	});

	// ---- tips ------------------------------------------------------------------------------------------------------------------------
	const CONTEXT = 'home_0';
	let tip = $state<Tip | null>(null);
	let tipTimer: ReturnType<typeof setTimeout> | undefined;
	let lastTipAt: number | null = null;
	const dismissedAt: Record<string, number> = {};

	function scheduleTip() {
		clearTimeout(tipTimer);
		const gone = dismissedAt[CONTEXT] === undefined ? null : Date.now() - dismissedAt[CONTEXT];
		const wait = gone !== null && gone < TIP_DISMISS_COOLDOWN_MS ? TIP_DISMISS_COOLDOWN_MS - gone : TIP_INITIAL_DELAY_MS;
		tipTimer = setTimeout(maybeShowTip, wait);
	}
	function maybeShowTip() {
		if (lastTipAt !== null && Date.now() - lastTipAt < TIP_GLOBAL_COOLDOWN_MS) {
			tipTimer = setTimeout(maybeShowTip, TIP_GLOBAL_COOLDOWN_MS - (Date.now() - lastTipAt));
			return;
		}
		showTip();
	}
	function reviewLimit(): number {
		const stored = prefs.getInt('vocabulary_review_daily_limit_v2');
		return stored === null ? DEFAULT_DAILY_LIMIT : Math.min(MAX_DAILY_LIMIT, Math.max(MIN_DAILY_LIMIT, stored));
	}
	function showTip() {
		if (open || tip || nudge || !learner.signedIn) return;
		const words = eligibleItemsForLanguage(vocab?.values() ?? [], learner.language);
		const doc = session.profile?.doc ?? {};
		const key = `fab_tip_idx_${CONTEXT}`;
		const picked = pickTip({ words, due: dailyQueue(words, reviewLimit()).length, streakDays: Number(doc.streakDays ?? 0) || 0, xp: Number(doc.xp ?? 0) || 0 }, prefs.getInt(key) ?? 0);
		if (!picked) return;
		prefs.setInt(key, picked.next);
		lastTipAt = Date.now();
		tip = picked.tip;
	}
	function closeTip() {
		dismissedAt[CONTEXT] = Date.now();
		tip = null;
	}
	const placementTarget = $derived(/^[a-c][12]/i.exec(learner.level ?? '')?.[0].toUpperCase() ?? 'A1');
	function act(which: 'primary' | 'secondary') {
		const k = tip?.kind;
		closeTip();
		if (k === 'find' && which === 'secondary') void goto(`/placement-test?lang=${encodeURIComponent(learner.language)}&level=${placementTarget}`);
		else if (k === 'find' || k === 'xp') open = true;
		else if (k === 'review' || k === 'milestone' || k === 'words') void goto('/vocabulary');
	}
	const primaryLabel = (k: Tip['kind']) => (k === 'review' ? t('Review Now') : k === 'milestone' ? t('Practice these words') : k === 'find' ? t('Find for me') : k === 'xp' ? t('Start a Lesson') : k === 'words' ? t('My Words') : null);
	const EMOJI: Record<Tip['kind'], string> = { review: '🧠', milestone: '🏆', find: '🎯', streak: '🔥', xp: '⚡', words: '📚' };

	// ---- the speaking nudge ----------------------------------------------------------------------------------------------------------
	let nudge = $state<{ word: VocabularyItem; state: 'idle' | 'listening' | 'result'; heard: string; score: number; paid: boolean } | null>(null);
	let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
	let lastNudgeAt: number | null = null;
	let listener: Listener | null = null;
	let listenTimer: ReturnType<typeof setTimeout> | undefined;

	function scheduleNudge() {
		clearTimeout(nudgeTimer);
		nudgeTimer = setTimeout(maybeShowNudge, NUDGE_IDLE_DELAY_MS);
	}
	function maybeShowNudge() {
		if (lastNudgeAt !== null && Date.now() - lastNudgeAt < NUDGE_COOLDOWN_MS) {
			nudgeTimer = setTimeout(maybeShowNudge, NUDGE_COOLDOWN_MS - (Date.now() - lastNudgeAt));
			return;
		}
		// never on top of another open piece of UI
		if (open || tip || nudge || !learner.signedIn || !recognitionAvailable()) return;
		const word = nudgeWord(eligibleItemsForLanguage(vocab?.values() ?? [], learner.language));
		if (!word) return;
		lastNudgeAt = Date.now();
		nudge = { word, state: 'idle', heard: '', score: 0, paid: false };
	}
	function dismissNudge() {
		stopListening();
		nudge = null;
		scheduleNudge();
	}
	async function listen() {
		if (!nudge) return;
		const { Listener } = await import('$lib/features/games/squash/speech');
		stopListening();
		nudge = { ...nudge, state: 'listening', heard: '' };
		listener = new Listener(
			learner.language,
			(heard, isFinal) => {
				if (!nudge) return;
				nudge = { ...nudge, heard };
				if (isFinal) finishListening();
			},
			() => finishListening()
		);
		listener.start();
		listenTimer = setTimeout(finishListening, 8000);
	}
	function stopListening() {
		clearTimeout(listenTimer);
		listener?.stop();
		listener = null;
	}
	function finishListening() {
		if (!nudge || nudge.state !== 'listening') return;
		stopListening();
		if (nudge.heard === '') {
			nudge = { ...nudge, state: 'idle' };
			return;
		}
		const score = transcriptMatch(nudge.word.word, nudge.heard);
		const win = score >= NUDGE_PASS && !nudge.paid;
		nudge = { ...nudge, state: 'result', score, paid: nudge.paid || win };
		if (win) void reward();
	}
	/** XP (AuthUpdateXP) and the pronunciation counters (AuthIncrementPronunciationsCompleted). */
	async function reward() {
		const uid = learner.uid;
		if (!uid) return;
		const doc = session.profile?.doc ?? {};
		const int = (v: unknown) => (typeof v === 'number' ? Math.trunc(v) : 0);
		const now = new Date();
		const c = nextPronunciationCounters({ pronunciationsCompleted: int(doc.pronunciationsCompleted), todayPronunciationsCompleted: int(doc.todayPronunciationsCompleted), lastPronunciationDate: readDate(doc.lastPronunciationDate) }, now);
		session.mergeProfileDoc({ xp: int(doc.xp) + NUDGE_XP, pronunciationsCompleted: c.pronunciationsCompleted, todayPronunciationsCompleted: c.todayPronunciationsCompleted, lastPronunciationDate: { seconds: Math.floor(now.getTime() / 1000), nanoseconds: 0 } });
		try {
			const b = await getBackend();
			await Promise.all([b.addXp(uid, NUDGE_XP), b.setPronunciationCounters(uid, c)]);
		} catch {
			// like the app, a write that fails is not shown to the person
		}
	}

	onDestroy(() => {
		clearTimeout(tipTimer);
		clearTimeout(nudgeTimer);
		stopListening();
	});
</script>

{#if open}
	<Modal bind:this={modal} title={t('Smart Lesson Finder')} sheet dismissible testid="finder-sheet" onclose={() => ((open = false), queueMicrotask(() => opener()?.focus()))}>
		{#if phase === 'input'}
			<div class="input" data-testid="finder-input">
				<p class="intro">{t('Learn better by studying what you love: books, games, movies, and videos.')}</p>
				<p class="q" id="finder-q">{t('What are you interested in?')}</p>
				<div class="chips" role="group" aria-labelledby="finder-q">
					{#each MOODS as [emoji, label], i (label)}
						<button type="button" class="chip" aria-pressed={chip === label} onclick={() => ((chip = label), (failed = false))} bind:this={() => (i === 0 ? firstChip : undefined), (v) => i === 0 && (firstChip = v ?? undefined)} data-testid={`finder-mood-${i}`}><span aria-hidden="true">{emoji}</span> {t(label)}</button>
					{/each}
				</div>
				<label class="free">
					<span>{t('Or describe what you want to learn')}</span>
					<textarea rows="2" maxlength="300" bind:value={text} oninput={() => (chip = null)} placeholder={t('e.g. "a short news story about food culture"')} data-testid="finder-text"></textarea>
				</label>
				{#if failed}<p class="err" role="alert" data-testid="finder-error">{t("Couldn't find a match.")}</p>{/if}
				<Button variant="primary" class="cta" onclick={() => void find()} data-testid="finder-find">{t('Find my perfect lesson')}</Button>
				{#if learner.signedIn}<Button class="cta" onclick={() => void find(true)} data-testid="finder-deep">{t('Deep Analysis')}</Button>{/if}
				{#if moved}<Button variant="quiet" onclick={() => (modal?.close(), onreset())} data-testid="finder-reset">{t('Reset button position')}</Button>{/if}
			</div>
		{:else if phase === 'thinking'}
			<div class="result" role="status" data-testid="finder-thinking">
				<p class="match" tabindex="-1" bind:this={heading}>{t('Analyzing lessons...')}</p>
			</div>
		{:else if result}
			<div class="result" data-testid="finder-result">
				<p class="match" tabindex="-1" bind:this={heading}>{t("Here's your perfect match:")}</p>
				<div class="pick">
					<div class="meta"><span class="tag">{t(kindOf(result.card))}</span><span class="tag diff">{result.card.difficulty}</span></div>
					<h3 data-testid="finder-title">{result.card.title}</h3>
					<ul class="why">
						{#if result.aiReason !== undefined}
							<li data-testid="finder-ai-reason">{result.aiReason || t('Chosen by AI based on your profile.')}</li>
						{:else}
							{#each result.reasons as r (r.kind)}<li>{reasonText(r)}</li>{:else}<li>{t('This lesson looks like a great fit for you!')}</li>{/each}
						{/if}
					</ul>
				</div>
				<Button variant="primary" class="cta" onclick={start} data-testid="finder-start">{t('Start lesson')}</Button>
				<Button variant="quiet" onclick={again} data-testid="finder-again">{t('Try another mood')}</Button>
			</div>
		{/if}
	</Modal>
{/if}

<!-- Tips and the nudge: a polite live region near the bottom, clear of the Import pill (right) and the now-playing bar. -->
<div class="stack" role="status" aria-live="polite" aria-atomic="true" data-testid="finder-live">
	{#if tip}
		<div class="bubble" data-testid="finder-tip" data-kind={tip.kind}>
			<div class="body">
				<span class="emoji" aria-hidden="true">{EMOJI[tip.kind]}</span>
				<div class="msg">
					<strong>
						{#if tip.kind === 'review'}{t('{count} Words Ready to Review', { count: tip.n })}
						{:else if tip.kind === 'milestone'}{t('Almost at {goal} words!', { goal: tip.n })}
						{:else if tip.kind === 'find'}{t('Find Your Perfect Lesson')}
						{:else if tip.kind === 'streak'}{t('{count}-Day Streak!', { count: tip.n })}
						{:else if tip.kind === 'xp'}{t('You Have {xp} XP', { xp: tip.n })}
						{:else}{t('{count} {language} Words Saved', { count: tip.n, language: learner.language.toUpperCase() })}{/if}
					</strong>
					<span>
						{#if tip.kind === 'review'}{t('A short review can help strengthen your recall. Start whenever it suits you.')}
						{:else if tip.kind === 'milestone'}{t("You're only {remaining} words away from your next vocabulary milestone. Keep going!", { remaining: tip.rest })}
						{:else if tip.kind === 'find'}{t('I can match a lesson to your {level} level and vocabulary gaps right now.', { level: placementTarget })}
						{:else if tip.kind === 'streak'}{t('Consistency beats talent. Learners who study daily improve 3× faster than weekend warriors.')}
						{:else if tip.kind === 'xp'}{t('Every lesson you complete earns more XP.')}
						{:else}{t('Native speakers use about 3,000 words for 95% of daily conversation. Keep adding!')}{/if}
					</span>
				</div>
				<button type="button" class="x" aria-label={t('Dismiss')} onclick={closeTip} data-testid="finder-tip-x">×</button>
			</div>
			{#if primaryLabel(tip.kind)}
				<div class="acts">
					<Button variant="primary" onclick={() => act('primary')} data-testid="finder-tip-primary">{primaryLabel(tip.kind)}</Button>
					{#if tip.kind === 'find'}<Button onclick={() => act('secondary')} data-testid="finder-tip-secondary">{t('Take Test')}</Button>{/if}
				</div>
			{/if}
		</div>
	{/if}
	{#if nudge}
		<div class="bubble nudge" data-testid="finder-nudge">
			<div class="body">
				<span class="emoji" aria-hidden="true">🎤</span>
				<div class="msg">
					<strong>{t('Quick speaking check.')}</strong>
					<span>{t('Say the word aloud; Fluly checks whether it was recognized. Earn {xp} XP.', { xp: NUDGE_XP })}</span>
				</div>
				<button type="button" class="x" aria-label={t('Dismiss')} onclick={dismissNudge} data-testid="finder-nudge-x">×</button>
			</div>
			<p class="word" lang={learner.language}><strong data-testid="finder-nudge-word">{nudge.word.word}</strong><em>{nudge.word.translation}</em></p>
			{#if nudge.heard}<p class="heard" data-testid="finder-nudge-heard">{t('I heard: {heard}', { heard: nudge.heard })}</p>{/if}
			{#if nudge.state === 'result'}
				<p class="score" data-testid="finder-nudge-score">{Math.trunc(nudge.score * 100)}%: {t(matchFeedback(nudge.score))}{#if nudge.paid} {t('Nailed it! +{xp} XP', { xp: NUDGE_XP })}{/if}</p>
			{/if}
			<div class="acts">
				{#if nudge.state === 'listening'}
					<Button variant="primary" onclick={finishListening} data-testid="finder-nudge-stop">{t('Done')}</Button>
				{:else}
					<Button variant="primary" onclick={() => void listen()} data-testid="finder-nudge-say">{nudge.state === 'result' ? t('Try again') : t('Say it')}</Button>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.input,
	.result {
		display: grid;
		gap: var(--space-3);
		min-inline-size: min(26rem, 80vw);
	}
	.intro,
	.q,
	.match {
		margin: 0;
	}
	.q {
		font-weight: 700;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.chip {
		padding: var(--space-1) var(--space-3);
		font: inherit;
		font-size: 0.9rem;
		color: inherit;
		background: var(--c-surface);
		border: 1.5px solid var(--c-border);
		border-radius: 999px;
		cursor: pointer;
	}
	.chip:hover {
		border-color: var(--c-border-strong);
	}
	.chip[aria-pressed='true'] {
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border-color: transparent;
		font-weight: 700;
	}
	.free {
		display: grid;
		gap: var(--space-1);
		font-size: 0.9rem;
		color: var(--c-muted);
	}
	textarea {
		box-sizing: border-box;
		inline-size: 100%;
		padding: var(--space-3);
		font: inherit;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-md, 0.75rem);
		resize: vertical;
	}
	.err {
		margin: 0;
		padding: var(--space-2) var(--space-3);
		color: var(--c-danger-text, var(--c-text));
		background: var(--c-danger-soft, var(--c-surface));
		border-radius: var(--radius-md, 0.75rem);
	}
	:global(.cta) {
		min-block-size: 3rem;
	}
	.pick {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-md, 0.75rem);
	}
	.pick h3 {
		margin: 0;
		font-size: 1.15rem;
	}
	.meta {
		display: flex;
		justify-content: space-between;
	}
	.tag {
		padding: 0.1rem 0.6rem;
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--c-accent-strong, var(--c-text));
		background: var(--c-accent-soft);
		border-radius: 999px;
	}
	.why {
		margin: 0;
		padding-inline-start: 1.2rem;
		color: var(--c-muted);
		font-size: 0.9rem;
	}
	/* Tips and the nudge: bottom centre, above the Import pill (bottom right, 1.25rem to about 4rem) and the now-playing bar that lifts it. */
	.stack {
		position: fixed;
		z-index: 26;
		inset-inline: 0;
		inset-block-end: calc(9rem + env(safe-area-inset-bottom));
		display: grid;
		justify-items: center;
		gap: var(--space-2);
		padding-inline: var(--space-4);
		pointer-events: none;
	}
	:global(:root:has([data-testid='now-playing'])) .stack {
		inset-block-end: calc(13rem + env(safe-area-inset-bottom));
	}
	.bubble {
		pointer-events: auto;
		display: grid;
		gap: var(--space-2);
		inline-size: min(30rem, 100%);
		box-sizing: border-box;
		padding: var(--space-3) var(--space-4);
		color: #fff;
		background: #1e1b4b;
		border: 1px solid #4b46a8;
		border-radius: 1.1rem;
		box-shadow: 0 10px 28px rgb(0 0 0 / 0.3);
		animation: tipIn 0.4s var(--ease-out) both;
	}
	.body {
		display: flex;
		gap: var(--space-3);
		align-items: flex-start;
	}
	.emoji {
		font-size: 1.4rem;
	}
	.msg {
		display: grid;
		flex: 1;
		gap: 0.2rem;
		font-size: 0.85rem;
		color: #d8d6ff;
	}
	.msg strong {
		font-size: 0.95rem;
		color: #fff;
	}
	.x {
		padding: 0 0.4rem;
		font-size: 1.4rem;
		line-height: 1;
		color: #d8d6ff;
		background: none;
		border: 0;
		cursor: pointer;
	}
	.x:focus-visible,
	.bubble :global(.btn:focus-visible) {
		outline: 2px solid #fff;
		outline-offset: 2px;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: flex-end;
	}
	.bubble :global(.btn) {
		border-radius: 999px;
	}
	.word {
		display: grid;
		justify-items: center;
		margin: 0;
		padding: var(--space-2);
		background: #2d2a6e;
		border-radius: 0.8rem;
	}
	.word strong {
		font-size: 1.6rem;
	}
	.word em {
		color: #d8d6ff;
		font-size: 0.85rem;
	}
	.heard,
	.score {
		margin: 0;
		font-size: 0.85rem;
		color: #d8d6ff;
	}
	@keyframes tipIn {
		from {
			opacity: 0;
			transform: translateY(24px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.bubble {
			animation: none;
		}
	}
</style>
