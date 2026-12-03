<script lang="ts">
	// /vocabulary: the review flow (Flutter's recognition review: four translations to choose from, rated by
	// correctness and speed, scheduled with the ported SRS) and the Words list.
	import { onMount, tick } from 'svelte';
	import { normalizeForm } from '$lib/domain/deck-optimizer';
	import { dailyQueueForLanguage, eligibleItemsForLanguage, review, DEFAULT_DAILY_LIMIT, MAX_DAILY_LIMIT, MIN_DAILY_LIMIT } from '$lib/domain/srs';
	import { hasUsableTranslation, type VocabularyItem } from '$lib/domain/vocabulary';
	import { calculateSmartXP, currentLevel } from '$lib/domain/xp';
	import { getLangCode } from '$lib/domain/language';
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { getBackend } from '$lib/firebase/backend';
	import { toast } from '$lib/ui/toast';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import Button from '$lib/ui/Button.svelte';
	import { loadVocabulary, updateVocabulary } from './vocabulary-service';
	import { XpBuffer } from './xp-buffer';
	import SignInDialog from '../auth/SignInDialog.svelte';

	let { onSessionComplete }: { onSessionComplete?: (a: { startedAt: Date; xp: number; timeZoneId: string }) => void } = $props();
	const t = i18n.t;
	const DAILY_LIMIT_KEY = 'vocabulary_review_daily_limit_v2';
	const REVIEW_COMPLETION_XP = 2;
	const RATING_1_XP = 2;

	// Immutable updates only (raw state): items are plain objects with Dates, handed to the backend as they are.
	let items = $state.raw<VocabularyItem[]>([]);
	let loaded = $state(false);
	let tab = $state<'review' | 'words'>('review');
	let dailyLimit = $state(DEFAULT_DAILY_LIMIT);
	let xp: XpBuffer | null = null;

	// ---- session ----
	let queue = $state.raw<VocabularyItem[]>([]);
	let initialCount = $state(0);
	let active = $state(false);
	let options = $state<string[]>([]);
	let selected = $state<string | null>(null);
	let correct = $state<boolean | null>(null);
	let locked = $state(false);
	let sessionXp = $state(0);
	let finishedXp = $state<number | null>(null);
	let cardStart = 0;
	let startedAt = new Date();
	let sessionZone = '';
	let speaking = $state(false);
	let wide = $state(false);
	/** The cards of the last finished session, for "Practise again" (ReviewSessionView._lastSessionItems). */
	let lastSession = $state.raw<VocabularyItem[]>([]);
	let autoStarted = false;
	let signInOpen = $state(false);

	// ---- words ----
	let search = $state('');
	let filter = $state<'all' | 'new' | 'learning' | 'mastered' | 'paused'>('all');

	const language = $derived(session.profile?.currentLanguage ?? '');
	const languageItems = $derived(eligibleItemsForLanguage(items, language));
	const dueItems = $derived(dailyQueueForLanguage(items, language, dailyLimit));
	const mastered = $derived(languageItems.filter((i) => i.status >= 5).length);
	const filtered = $derived(
		languageItems
			.filter((i) => {
				const q = search.toLowerCase();
				if (q !== '' && !i.word.toLowerCase().includes(q) && !i.translation.toLowerCase().includes(q)) return false;
				if (filter === 'new') return i.status === 0 && !i.isSuspended;
				if (filter === 'learning') return i.status > 0 && i.status < 5 && !i.isSuspended;
				if (filter === 'mastered') return i.status === 5 && !i.isSuspended;
				if (filter === 'paused') return i.isSuspended;
				return true;
			})
			.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
	);

	onMount(() => {
		const stored = browserPrefs().getInt(DAILY_LIMIT_KEY);
		if (stored !== null) dailyLimit = Math.min(MAX_DAILY_LIMIT, Math.max(MIN_DAILY_LIMIT, stored));
		const onResize = () => (wide = innerWidth >= 900);
		onResize();
		addEventListener('resize', onResize);
		const onVisibility = () => document.visibilityState === 'hidden' && xp?.flushOnUnload();
		addEventListener('pagehide', flushXpOnUnload);
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			removeEventListener('resize', onResize);
			removeEventListener('pagehide', flushXpOnUnload);
			document.removeEventListener('visibilitychange', onVisibility);
			void xp?.flush();
		};
	});
	const flushXpOnUnload = () => xp?.flushOnUnload();

	let loadedFor = '';
	$effect(() => {
		const uid = session.status === 'signed-in' ? session.user?.uid : null;
		if (!uid || uid === loadedFor) return;
		loadedFor = uid;
		void (async () => {
			const backend = await getBackend();
			xp = new XpBuffer(getBackend, uid);
			items = await loadVocabulary(backend, uid);
			loaded = true;
			// ReviewSessionView.initState: a session starts by itself when cards are due.
			if (!autoStarted) {
				autoStarted = true;
				await tick();
				if (dueItems.length > 0 && !active) startSession();
			}
		})();
	});

	function saveLimit(v: number) {
		dailyLimit = Math.min(MAX_DAILY_LIMIT, Math.max(MIN_DAILY_LIMIT, Math.trunc(v)));
		browserPrefs().setInt(DAILY_LIMIT_KEY, dailyLimit);
	}

	const shuffle = <T,>(a: T[]): T[] => {
		const out = [...a];
		for (let i = out.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[out[i], out[j]] = [out[j], out[i]];
		}
		return out;
	};

	/** _optionsFor: the right translation plus up to three others (same language first), 4 options, shuffled. */
	function optionsFor(item: VocabularyItem): string[] {
		const expected = item.translation.trim();
		const norm = normalizeForm(expected);
		const opts = new Set<string>([expected]);
		const pool = items.filter((i) => hasUsableTranslation(i.translation));
		const take = (candidates: string[]) => {
			for (const v of shuffle(candidates)) {
				if (opts.size >= 4) break;
				if (v !== '' && normalizeForm(v) !== norm && !opts.has(v)) opts.add(v);
			}
		};
		take(pool.filter((i) => i.language === item.language).map((i) => i.translation.trim()));
		if (opts.size < 4) take(pool.map((i) => i.translation.trim()));
		for (const f of ['yes', 'no', 'hello', 'goodbye', 'thank you', 'please']) {
			if (opts.size >= 4) break;
			if (!opts.has(f) && normalizeForm(f) !== norm) opts.add(f);
		}
		return shuffle([...opts]);
	}

	function startSession(from: VocabularyItem[] = dueItems) {
		const valid = from.filter((i) => i.word.trim() !== '' && hasUsableTranslation(i.translation) && !i.isSuspended);
		startedAt = new Date();
		sessionZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local'; // _sessionTimeZoneId
		queue = [...valid];
		lastSession = valid;
		initialCount = valid.length;
		active = valid.length > 0;
		sessionXp = 0;
		finishedXp = null;
		prepare();
	}

	function prepare() {
		selected = null;
		correct = null;
		locked = false;
		cardStart = Date.now();
		if (queue.length > 0) options = optionsFor(queue[0]);
	}

	function choose(option: string) {
		if (locked || queue.length === 0) return;
		const item = queue[0];
		const ok = normalizeForm(option) === normalizeForm(item.translation);
		selected = option;
		correct = ok;
		locked = true;
		const elapsed = (Date.now() - cardStart) / 1000;
		const rating = ok ? (elapsed <= 6 && item.reviewCount > 0 ? 4 : 3) : 1;
		setTimeout(() => void complete(rating), 900);
	}

	async function complete(rating: number) {
		const item = queue[0];
		const uid = session.user?.uid;
		if (!item || !uid) return advance();
		const reviewed = review(item, { rating, mode: 'recognition' });
		// MasteryService.record for each answer (recognition mode), in the background as Flutter does.
		void import('$lib/features/mastery/evidence')
			.then(({ recordEvidence }) =>
				recordEvidence({
					userId: uid,
					language: getLangCode(item.language),
					ability: 'recognitionVocabulary',
					score: rating > 1 ? 1 : 0,
					reliability: 0.85,
					source: 'vocabulary_recognition',
					sourceId: item.id,
					description: `${rating > 1 ? 'Completed' : 'Missed'} recognition review for “${item.word}”`,
					taskId: 'recall_everyday_words',
					metadata: { rating, stability: reviewed.stability, difficulty: reviewed.difficulty, lapses: reviewed.lapses, nextDueAt: reviewed.dueAt.toISOString() }
				})
			)
			.catch(() => {});
		const gained =
			rating === 1
				? RATING_1_XP
				: calculateSmartXP({ word: item.word, langCode: item.language, oldStatus: item.status, newStatus: reviewed.status, userLevel: currentLevel(session.profile ?? {}) });
		sessionXp += gained;
		xp?.add(gained);
		items = items.map((i) => (i.id === item.id ? reviewed : i));
		try {
			await updateVocabulary(await getBackend(), uid, reviewed);
		} catch {
			// Flutter's bloc reports the error; the card keeps its state locally and the next load restores the truth
		}
		if (reviewed.isSuspended && !item.isSuspended) toast(t('This difficult card was paused. Seeing it in a future lesson will bring it back in context.'), 6000);
		advance();
	}

	function advance() {
		queue = queue.slice(1);
		if (queue.length === 0) {
			active = false;
			finishedXp = sessionXp + REVIEW_COMPLETION_XP;
			xp?.add(REVIEW_COMPLETION_XP);
			void xp?.flush();
			onSessionComplete?.({ startedAt, xp: finishedXp, timeZoneId: sessionZone });
		} else prepare();
		void tick();
	}

	let clip: HTMLAudioElement | null = null;
	let clipTimer: ReturnType<typeof setTimeout> | undefined;
	let playGeneration = 0;
	function stopClip() {
		clearTimeout(clipTimer);
		clip?.pause();
		clip = null;
	}

	async function speak(word: string, lang: string) {
		const mine = ++playGeneration;
		stopClip();
		const { Tts } = await import('$lib/features/playback/tts');
		if (mine !== playGeneration) return;
		speaking = true;
		await new Tts().speak(word, lang);
		speaking = false;
	}

	/** _playContextPrompt: the lesson's own audio from the word's timestamp (to audioEnd, else 8 s), or the sentence by TTS. */
	async function playContext(item: VocabularyItem) {
		const mine = ++playGeneration;
		stopClip();
		const url = item.sourceAudioUrl?.trim() ?? '';
		const start = item.timestamp;
		if (url !== '' && start !== null && /^https?:/i.test(url) && !/youtu\.?be/i.test(url)) {
			try {
				const a = new Audio(url);
				clip = a;
				a.currentTime = start;
				await a.play();
				if (mine !== playGeneration) return a.pause();
				const end = item.audioEnd !== null && item.audioEnd > start ? item.audioEnd : start + 8;
				clipTimer = setTimeout(() => mine === playGeneration && a.pause(), (end - start) * 1000);
				return;
			} catch {
				// Some lesson URLs need a video player: TTS is the fallback, as in Flutter.
				if (mine !== playGeneration) return;
				stopClip();
			}
		}
		const sentence = item.sentenceContext?.trim() ?? '';
		const { Tts } = await import('$lib/features/playback/tts');
		if (mine !== playGeneration) return;
		await new Tts().speak(sentence !== '' ? sentence : item.word, item.language);
	}

	/** _getStatusColor as a class: new, struggling (1-2), learning (3-4), mastered (5). */
	const statusClass = (s: number) => (s === 0 ? 'new' : s < 3 ? 'low' : s < 5 ? 'mid' : 'top');

	/** _formatDue */
	function formatDue(due: Date): string {
		const ms = due.getTime() - Date.now();
		if (ms < 0) return t('now');
		const hours = Math.floor(ms / 3_600_000);
		return hours < 24 ? t('in {count}h', { count: hours + 1 }) : t('in {count}d', { count: Math.floor(hours / 24) + 1 });
	}

	/** _suspensionLabel */
	function suspensionLabel(reason: string | null): string {
		if (reason?.startsWith('duplicate_lemma:')) return t('duplicate inflection');
		if (reason === 'leech_low_value') return t('needs fresh lesson context');
		return t('not in the review queue');
	}

	function onKey(e: KeyboardEvent) {
		if (!active || !wide || locked || e.ctrlKey || e.metaKey || e.altKey) return;
		const n = Number(e.key);
		if (n >= 1 && n <= options.length) choose(options[n - 1]);
	}

	let confirmDelete = $state<string | null>(null);
	async function remove(item: VocabularyItem) {
		const uid = session.user?.uid;
		if (!uid) return;
		await (await getBackend()).deleteVocabulary(uid, item.id);
		items = items.filter((i) => i.id !== item.id);
		confirmDelete = null;
	}

	$effect(() => () => {
		playGeneration++;
		stopClip();
	});

	const languageName = $derived(AVAILABLE_LANGUAGES.find(([c]) => c === getLangCode(language))?.[1] ?? language);
</script>

<svelte:window onkeydown={onKey} />

<section class="vocab" aria-labelledby="v-h">
	{#if session.status === 'guest'}
		<div class="guest" data-testid="vocab-guest">
			<span class="guest-icon" aria-hidden="true">
				<svg viewBox="0 0 24 24"><rect x="3" y="6" width="14" height="14" rx="2.5" /><path d="M7 3h11.5A2.5 2.5 0 0 1 21 5.5V17" /></svg>
			</span>
			<h1 id="v-h">{t('Build a vocabulary that follows you')}</h1>
			<p>{t('Create an account to sync tapped words, translations, and review progress across devices.')}</p>
			<Button variant="primary" onclick={() => (signInOpen = true)} data-testid="vocab-signin">{t('Create Account to Save Progress')}</Button>
		</div>
	{:else}
		<header class="head">
			<div class="intro">
				<h1 id="v-h">{t('Vocabulary')}</h1>
				{#if language}<p class="muted">{t('Review what is due and keep building your {language} deck.', { language: languageName })}</p>{/if}
			</div>
			{#if loaded}
				<ul class="tiles" data-testid="vocab-stats">
					<li class="tile total">
						<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="14" height="14" rx="2.5" /><path d="M7 3h11.5A2.5 2.5 0 0 1 21 5.5V17" /></svg>
						<span><strong data-testid="stat-total">{languageItems.length}</strong><small>{t('Total words')}</small></span>
					</li>
					<li class="tile due">
						<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
						<span><strong data-testid="stat-due">{dueItems.length}</strong><small>{t('Due now')}</small></span>
					</li>
					<li class="tile top">
						<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="6" /><path d="m8.5 14-1.5 7 5-3 5 3-1.5-7" /></svg>
						<span><strong data-testid="stat-mastered">{mastered}</strong><small>{t('Mastered')}</small></span>
					</li>
				</ul>
			{/if}
		</header>

		{#if !loaded}
			<p class="muted" role="status">{t('Loading...')}</p>
		{:else}
			<div class="tabs" role="tablist">
				<button role="tab" aria-selected={tab === 'review'} class:on={tab === 'review'} onclick={() => (tab = 'review')} data-testid="tab-review">{t('Review')}</button>
				<button role="tab" aria-selected={tab === 'words'} class:on={tab === 'words'} onclick={() => (tab = 'words')} data-testid="tab-words">{t('Words')}</button>
			</div>

			{#if tab === 'review'}
				{#if active && queue.length > 0}
					{@const item = queue[0]}
					<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax={initialCount} aria-valuenow={initialCount - queue.length} aria-label={t('Progress')}>
						<span style:inline-size={`${((initialCount - queue.length) / initialCount) * 100}%`}></span>
					</div>
					<article class="card" data-testid="review-card">
						<p class="mode">
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
							{t('Review')}
						</p>
						<p class="ask">{t('What does this mean?')}</p>
						<div class="prompt">
							<button type="button" class="speaker" onclick={() => speak(item.word, item.language)} disabled={speaking} aria-label={t('Play word')} title={t('Play word')} data-testid="review-speak">
								<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /></svg>
							</button>
							<h2 lang={item.language} data-testid="review-word">{item.word}</h2>
						</div>
						<div class="opts" role="group" aria-label={t('Choose the translation')}>
							{#each options as opt, i (opt)}
								<button
									class="opt"
									class:right={locked && normalizeForm(opt) === normalizeForm(item.translation)}
									class:wrong={locked && selected === opt && correct === false}
									disabled={locked}
									aria-keyshortcuts={wide ? String(i + 1) : undefined}
									onclick={() => choose(opt)}
									data-testid={`opt-${i}`}
								>{#if wide}<kbd aria-hidden="true">{i + 1}</kbd> {/if}{opt}</button>
							{/each}
						</div>
						<p role="status" class="feedback" class:ok={correct === true} class:bad={correct === false} data-testid="feedback">{correct === null ? '' : correct ? t('Correct!') : `${t('Not quite')}: ${item.word} = ${item.translation}`}</p>
						{#if item.sentenceContext?.trim()}
							<div class="context" data-testid="review-context">
								<p class="label">{t('FROM YOUR LESSON')}</p>
								<div class="context-row">
									<button type="button" class="speaker small" onclick={() => playContext(item)} aria-label={t('Play sentence or phrase')} title={t('Play sentence or phrase')} data-testid="review-context-play">
										<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /></svg>
									</button>
									<p lang={item.language}>{item.sentenceContext}</p>
								</div>
							</div>
						{/if}
					</article>
				{:else if finishedXp !== null}
					<div class="done" data-testid="session-complete">
						<svg class="big gold" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z" /><path d="M17 6h3a3 3 0 0 1-3 4M7 6H4a3 3 0 0 0 3 4" /></svg>
						<h2>{t('Session Complete!')}</h2>
						<p class="xp">+{finishedXp} XP</p>
						<div class="row">
							<Button variant="primary" onclick={() => startSession(lastSession)} disabled={lastSession.length === 0} data-testid="practise-again">{t('Practise again')}</Button>
							{#if dueItems.length > 0}<Button onclick={() => startSession()}>{t('Review more')}</Button>{/if}
						</div>
					</div>
				{:else if dueItems.length === 0}
					<div class="done" data-testid="all-caught-up">
						<svg class="big" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
						<h2>{t('You are caught up')}</h2>
						<p class="muted">{languageItems.length === 0 ? t('You are all caught up. Save words while reading to review them here.') : t('Your next cards will appear when their memory strength needs attention.')}</p>
					</div>
				{:else}
					<div class="done">
						<Button variant="primary" onclick={() => startSession()} data-testid="start-review">{t('Start review')} ({dueItems.length})</Button>
					</div>
				{/if}
				<label class="limit">{t('Daily review limit')}
					<select value={String(dailyLimit)} onchange={(e) => saveLimit(Number(e.currentTarget.value))} data-testid="daily-limit">
						{#each [5, 10, 20, 30, 50, 100] as n (n)}<option value={String(n)}>{n}</option>{/each}
					</select>
				</label>
			{:else}
				<div class="filters">
					<input type="search" bind:value={search} placeholder={t('Search your words...')} aria-label={t('Search')} data-testid="words-search" />
					<select bind:value={filter} aria-label={t('Filter')} data-testid="words-filter">
						<option value="all">{t('All')}</option><option value="new">{t('New')}</option><option value="learning">{t('Learning')}</option>
						<option value="mastered">{t('Mastered')}</option><option value="paused">{t('Paused')}</option>
					</select>
				</div>
				<ul class="words" data-testid="words-list">
					{#each filtered as w (w.id)}
						<li class="word" data-testid="word-row">
							<div class="word-head">
								<span class={`st ${statusClass(w.status)}`} role="img" aria-label={w.isSuspended ? t('Paused') : `${t('Status')} ${w.status}`}>
									{#if w.isSuspended}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12" /></svg>{:else}{w.status}{/if}
								</span>
								<span class="w"><strong lang={w.language}>{w.word}</strong><span class="muted tr">{w.translation}</span></span>
								<button type="button" class="speaker small" onclick={() => speak(w.word, w.language)} aria-label={`${t('Play word')}: ${w.word}`} data-testid="word-speak">
									<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /></svg>
								</button>
							</div>
							<details data-testid="word-details">
								<summary>{t('Details')}</summary>
								{#if w.sentenceContext?.trim()}
									<p class="label">{t('CONTEXT')}</p>
									<p class="quote" lang={w.language}>{w.sentenceContext}</p>
								{/if}
								<div class="meta-row">
									<span class="seen">{t('Seen {count} times', { count: w.timesEncountered })}</span>
									{#if w.sentenceContext?.trim()}
										<button type="button" class="play-context" onclick={() => playContext(w)} data-testid="word-context-play">
											<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5 3.5-5 3.5v-7Z" /></svg>
											{t('Play context')}
										</button>
									{/if}
								</div>
								<p class="mem" class:paused={w.isSuspended} data-testid="word-meta">
									{w.isSuspended
										? `${t('Paused')}: ${suspensionLabel(w.suspensionReason)}`
										: t('Memory {memory}d · Difficulty {difficulty}/10 · Due {due}', { memory: w.stability.toFixed(1), difficulty: w.difficulty.toFixed(1), due: formatDue(w.dueAt) })}
								</p>
								<div class="del">
									{#if confirmDelete === w.id}
										<Button variant="primary" onclick={() => remove(w)} data-testid="confirm-delete">{t('Delete')}</Button>
										<Button variant="quiet" onclick={() => (confirmDelete = null)}>{t('Cancel')}</Button>
									{:else}
										<Button variant="quiet" onclick={() => (confirmDelete = w.id)} aria-label={`${t('Delete')} ${w.word}`} data-testid="delete-word">{t('Delete')}</Button>
									{/if}
								</div>
							</details>
						</li>
					{/each}
				</ul>
				{#if filtered.length === 0}<p class="muted">{t('No words here yet.')}</p>{/if}
			{/if}
		{/if}
	{/if}
</section>
{#if signInOpen}<SignInDialog onclose={() => (signInOpen = false)} />{/if}

<style>
	.vocab {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 52rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2 {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
		margin: 0;
	}
	svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	/* Guest: VocabularyScreen's sign-in card. */
	.guest {
		display: grid;
		justify-items: center;
		gap: var(--space-3);
		max-inline-size: 30rem;
		margin: var(--space-8, 3rem) auto 0;
		padding: var(--space-8, 2.5rem) var(--space-6);
		text-align: center;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-xl);
		box-shadow: var(--c-shadow);
	}
	.guest h1 {
		font-size: 1.5rem;
		font-weight: 900;
	}
	.guest p {
		margin: 0 0 var(--space-3);
		color: var(--c-muted);
		line-height: 1.5;
	}
	.guest-icon {
		display: grid;
		place-items: center;
		inline-size: 4.75rem;
		block-size: 4.75rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
	}
	.guest-icon svg {
		inline-size: 2.4rem;
		block-size: 2.4rem;
	}

	/* Header with the three metric tiles. */
	.head {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4);
		align-items: center;
		justify-content: space-between;
	}
	.intro {
		display: grid;
		gap: var(--space-1);
		flex: 1 1 16rem;
	}
	.intro h1 {
		font-weight: 900;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--space-3);
		flex: 1 1 24rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.tile {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		min-inline-size: 0;
		padding: 0.8rem 1rem;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 1rem;
		box-shadow: var(--c-shadow);
	}
	.tile svg {
		flex: none;
		inline-size: 1.4rem;
		block-size: 1.4rem;
	}
	.tile span {
		display: grid;
		min-inline-size: 0;
	}
	.tile strong {
		font-size: 1.15rem;
		font-weight: 900;
	}
	.tile small {
		color: var(--c-muted);
		font-size: 0.75rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.tile.total svg {
		color: var(--c-accent);
	}
	.tile.due svg {
		color: var(--c-gold);
	}
	.tile.top svg {
		color: var(--c-known);
	}
	@media (max-width: 30rem) {
		.tile {
			flex-direction: column;
			align-items: flex-start;
			padding: 0.65rem 0.75rem;
		}
	}

	.tabs {
		display: flex;
		gap: var(--space-2);
	}
	.tabs button,
	.opt {
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		font: inherit;
		font-weight: 600;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
		transition:
			transform var(--duration-fast) var(--ease-out),
			background var(--duration-fast) var(--ease-out),
			border-color var(--duration-fast) var(--ease-out);
	}
	.tabs button:hover,
	.opt:hover:not([disabled]) {
		border-color: var(--c-border-strong);
		background: var(--c-surface-elevated);
		transform: translateY(-1px);
	}
	.tabs button.on {
		background: var(--c-accent-grad, var(--c-accent));
		color: var(--c-accent-text);
		border-color: transparent;
		box-shadow: var(--c-glow);
	}
	.progress {
		block-size: 0.5rem;
		background: var(--c-surface-subtle);
		border-radius: 999px;
		overflow: hidden;
	}
	.progress span {
		display: block;
		block-size: 100%;
		background: var(--c-accent-grad, var(--c-accent));
		border-radius: 999px;
		transition: inline-size var(--duration-base) var(--ease-out);
	}

	/* The review card. */
	.card {
		display: grid;
		gap: var(--space-4);
		padding: var(--space-6);
		background: linear-gradient(145deg, var(--c-surface), var(--c-surface-elevated));
		border: 2px solid var(--c-border-strong);
		border-radius: var(--radius-xl);
		box-shadow: var(--c-shadow-hover);
		animation: rise var(--duration-base) var(--ease-out);
	}
	@keyframes rise {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
	}
	.mode {
		justify-self: center;
		display: inline-flex;
		gap: 0.45rem;
		align-items: center;
		margin: 0;
		padding: 0.4rem 0.8rem;
		font-weight: 900;
		color: var(--c-link);
		background: var(--c-accent-soft);
		border-radius: 999px;
	}
	.mode svg {
		inline-size: 1rem;
		block-size: 1rem;
	}
	.ask {
		margin: 0;
		text-align: center;
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--c-muted);
	}
	.prompt {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		justify-content: center;
	}
	.prompt h2 {
		font-size: 2.125rem;
		font-weight: 900;
		overflow-wrap: anywhere;
	}
	.speaker {
		flex: none;
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-link);
		background: transparent;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out);
	}
	.speaker:hover:not([disabled]) {
		background: var(--c-accent-soft);
	}
	.speaker:focus-visible,
	.play-context:focus-visible,
	summary:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.speaker svg {
		inline-size: 1.6rem;
		block-size: 1.6rem;
	}
	.speaker.small {
		inline-size: 2.5rem;
		block-size: 2.5rem;
	}
	.speaker.small svg {
		inline-size: 1.3rem;
		block-size: 1.3rem;
	}
	.opts {
		display: grid;
		gap: var(--space-3);
	}
	.opt {
		padding: 1rem 1.1rem;
		text-align: start;
		border-color: var(--c-border-strong);
		border-radius: 1rem;
	}
	.opt.right {
		border-color: var(--c-known);
		outline: 2px solid var(--c-known);
	}
	.opt.wrong {
		border-color: var(--c-error);
		outline: 2px solid var(--c-error);
	}
	.feedback {
		margin: 0;
		text-align: center;
		font-weight: 900;
		border-radius: 0.9rem;
	}
	.feedback:empty {
		display: none;
	}
	.feedback.ok,
	.feedback.bad {
		padding: 0.85rem;
	}
	.feedback.ok {
		color: var(--c-known);
		background: color-mix(in srgb, var(--c-known) 12%, transparent);
	}
	.feedback.bad {
		color: var(--c-error);
		background: color-mix(in srgb, var(--c-error) 12%, transparent);
	}
	.context {
		display: grid;
		gap: var(--space-1);
		padding: 0.85rem;
		background: var(--c-surface-subtle);
		border-radius: 0.9rem;
	}
	.label {
		margin: 0;
		font-size: 0.6875rem;
		font-weight: 900;
		letter-spacing: 0.08em;
		color: var(--c-link);
	}
	.context-row {
		display: flex;
		gap: var(--space-2);
		align-items: flex-start;
	}
	.context-row p {
		margin: 0.55rem 0 0;
		line-height: 1.45;
	}

	/* Finished and caught-up states. */
	.done {
		display: grid;
		justify-items: center;
		gap: var(--space-3);
		padding: var(--space-6) var(--space-4);
		text-align: center;
	}
	.done .row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: center;
	}
	.big {
		inline-size: 4.5rem;
		block-size: 4.5rem;
		color: var(--c-accent);
		stroke-width: 1.6;
	}
	.big.gold {
		color: var(--c-gold);
	}
	.done h2 {
		font-size: 1.5rem;
		font-weight: 900;
	}
	.xp {
		margin: 0;
		font-weight: 800;
		color: var(--c-gold);
	}
	.limit {
		display: inline-flex;
		gap: var(--space-2);
		align-items: center;
		justify-self: start;
		color: var(--c-muted);
	}
	select,
	input[type='search'] {
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
	}
	input[type='search'] {
		flex: 1 1 14rem;
	}
	.filters {
		display: flex;
		gap: var(--space-2);
		flex-wrap: wrap;
	}

	/* Word rows (LibraryView._buildWordCard). */
	.words {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--space-3);
	}
	.word {
		display: grid;
		gap: var(--space-1);
		padding: var(--space-3) var(--space-4);
		background: var(--c-surface);
		border: 1.5px solid var(--c-border);
		border-radius: 1.25rem;
		box-shadow: var(--c-shadow);
	}
	.word-head {
		display: flex;
		gap: var(--space-3);
		align-items: center;
	}
	.st {
		flex: none;
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		font-weight: 900;
		border: 2px solid currentColor;
		border-radius: 50%;
		background: color-mix(in srgb, currentColor 12%, transparent);
	}
	.st svg {
		inline-size: 1.1rem;
		block-size: 1.1rem;
		stroke-width: 3;
	}
	.st.new {
		color: var(--c-new);
	}
	.st.low {
		color: var(--c-error);
	}
	.st.mid {
		color: var(--c-gold);
	}
	.st.top {
		color: var(--c-known);
	}
	.w {
		display: grid;
		flex: 1;
		min-inline-size: 0;
	}
	.w strong {
		font-size: 1.0625rem;
		font-weight: 900;
		overflow-wrap: anywhere;
	}
	.tr {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	details {
		padding-inline-start: calc(2.75rem + var(--space-3));
	}
	summary {
		inline-size: fit-content;
		padding-block: 0.25rem;
		font-size: 0.8125rem;
		font-weight: 700;
		color: var(--c-link);
		cursor: pointer;
		border-radius: 0.4rem;
	}
	details[open] summary {
		margin-block-end: var(--space-2);
	}
	.quote {
		margin: var(--space-1) 0 var(--space-3);
		font-style: italic;
		line-height: 1.45;
		color: var(--c-muted);
	}
	.meta-row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		justify-content: space-between;
	}
	.seen,
	.mem {
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--c-muted);
	}
	.mem {
		margin: var(--space-2) 0 0;
	}
	.mem.paused {
		color: var(--c-gold);
	}
	.play-context {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
		min-block-size: 2.25rem;
		padding: 0.3rem 0.7rem;
		font: inherit;
		font-size: 0.75rem;
		font-weight: 900;
		color: var(--c-gold);
		background: var(--c-gold-soft);
		border: 0;
		border-radius: 0.5rem;
		cursor: pointer;
	}
	.play-context svg {
		inline-size: 1rem;
		block-size: 1rem;
	}
	.del {
		display: flex;
		gap: var(--space-2);
		margin-block-start: var(--space-2);
	}
	kbd {
		display: inline-grid;
		place-items: center;
		min-inline-size: 1.5rem;
		margin-inline-end: var(--space-2);
		padding: 0 0.3rem;
		font: 700 0.75rem/1.5 var(--font-ui, system-ui);
		color: var(--c-muted);
		border: 1px solid var(--c-border-strong);
		border-radius: 0.35rem;
	}
	@media (prefers-reduced-motion: reduce) {
		.card {
			animation: none;
		}
	}
</style>
