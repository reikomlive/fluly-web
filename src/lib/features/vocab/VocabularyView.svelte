<script lang="ts">
	// /vocabulary: the review flow (Flutter's recognition review: four translations to choose from, rated by
	// correctness and speed, scheduled with the ported SRS) and the Words list.
	import { onMount, tick } from 'svelte';
	import { normalizeForm } from '$lib/domain/deck-optimizer';
	import { dailyQueueForLanguage, eligibleItemsForLanguage, review, DEFAULT_DAILY_LIMIT, MAX_DAILY_LIMIT, MIN_DAILY_LIMIT } from '$lib/domain/srs';
	import { hasUsableTranslation, type VocabularyItem } from '$lib/domain/vocabulary';
	import { calculateSmartXP, currentLevel } from '$lib/domain/xp';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { browserPrefs } from '$lib/storage/prefs';
	import Button from '$lib/ui/Button.svelte';
	import { loadVocabulary, updateVocabulary } from './vocabulary-service';
	import { XpBuffer } from './xp-buffer';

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

	function startSession() {
		const valid = dueItems.filter((i) => i.word.trim() !== '' && hasUsableTranslation(i.translation) && !i.isSuspended);
		startedAt = new Date();
		sessionZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local'; // _sessionTimeZoneId
		queue = [...valid];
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

	async function speak(word: string, lang: string) {
		const { Tts } = await import('$lib/features/playback/tts');
		speaking = true;
		await new Tts().speak(word, lang);
		speaking = false;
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
</script>

<svelte:window onkeydown={onKey} />

<section class="vocab" aria-labelledby="v-h">
	<h1 id="v-h">{t('Vocabulary')}</h1>

	{#if session.status === 'guest'}
		<p class="muted" data-testid="vocab-guest">{t('Sign in to review your saved words.')}</p>
	{:else if !loaded}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else}
		<p class="stats" data-testid="vocab-stats">
			<span data-testid="stat-total">{languageItems.length}</span> {t('words')} &middot; <span data-testid="stat-due">{dueItems.length}</span> {t('due')} &middot;
			<span data-testid="stat-mastered">{mastered}</span> {t('mastered')}
		</p>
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
					<p class="badge">{t('Review')}</p>
					<h2 lang={item.language} data-testid="review-word">{item.word}</h2>
					<Button variant="quiet" onclick={() => speak(item.word, item.language)} disabled={speaking} aria-label={t('Play word')} data-testid="review-speak">{t('Play word')}</Button>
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
					<p role="status" class="feedback" data-testid="feedback">{correct === null ? '' : correct ? t('Correct!') : `${t('Not quite')}: ${item.translation}`}</p>
				</article>
			{:else if finishedXp !== null}
				<div class="done" data-testid="session-complete">
					<h2>{t('Session Complete!')}</h2>
					<p>+{finishedXp} XP</p>
					<Button variant="primary" onclick={startSession} disabled={dueItems.length === 0}>{t('Review more')}</Button>
				</div>
			{:else if dueItems.length === 0}
				<p class="muted" data-testid="all-caught-up">{t('You are all caught up. Save words while reading to review them here.')}</p>
			{:else}
				<Button variant="primary" onclick={startSession} data-testid="start-review">{t('Start review')} ({dueItems.length})</Button>
			{/if}
			<label class="limit">{t('Daily review limit')}
				<select value={String(dailyLimit)} onchange={(e) => saveLimit(Number(e.currentTarget.value))} data-testid="daily-limit">
					{#each [5, 10, 20, 30, 50, 100] as n (n)}<option value={String(n)}>{n}</option>{/each}
				</select>
			</label>
		{:else}
			<div class="filters">
				<input type="search" bind:value={search} placeholder={t('Search')} aria-label={t('Search')} data-testid="words-search" />
				<select bind:value={filter} aria-label={t('Filter')} data-testid="words-filter">
					<option value="all">{t('All')}</option><option value="new">{t('New')}</option><option value="learning">{t('Learning')}</option>
					<option value="mastered">{t('Mastered')}</option><option value="paused">{t('Paused')}</option>
				</select>
			</div>
			<ul class="words" data-testid="words-list">
				{#each filtered as w (w.id)}
					<li>
						<span class="st" aria-label={w.isSuspended ? t('Paused') : `${t('Status')} ${w.status}`}>{w.isSuspended ? '⏸' : w.status}</span>
						<span class="w"><strong lang={w.language}>{w.word}</strong><span class="muted">{w.translation}</span></span>
						{#if confirmDelete === w.id}
							<Button variant="primary" onclick={() => remove(w)} data-testid="confirm-delete">{t('Delete')}</Button>
							<Button variant="quiet" onclick={() => (confirmDelete = null)}>{t('Cancel')}</Button>
						{:else}
							<Button variant="quiet" onclick={() => (confirmDelete = w.id)} aria-label={`${t('Delete')} ${w.word}`} data-testid="delete-word">{t('Delete')}</Button>
						{/if}
					</li>
				{/each}
			</ul>
			{#if filtered.length === 0}<p class="muted">{t('No words here yet.')}</p>{/if}
		{/if}
	{/if}
</section>

<style>
	.vocab {
		display: grid;
		gap: var(--space-4);
		max-inline-size: 48rem;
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
	.stats {
		margin: 0;
		color: var(--c-muted);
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
	.card {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-6);
		background: linear-gradient(145deg, var(--c-surface), var(--c-surface-elevated));
		border: 2px solid var(--c-border-strong);
		border-radius: var(--radius-xl);
		box-shadow: var(--c-shadow-hover);
	}
	.card h2 {
		font-size: 2.125rem;
		text-align: center;
		overflow-wrap: anywhere;
	}
	.badge {
		margin: 0;
		color: var(--c-muted);
		font-weight: 600;
	}
	.opts {
		display: grid;
		gap: var(--space-2);
	}
	.opt {
		text-align: start;
	}
	.opt.right {
		border-color: var(--c-accent);
		outline: 2px solid var(--c-accent);
	}
	.opt.wrong {
		border-color: var(--c-error);
		outline: 2px solid var(--c-error);
	}
	.feedback {
		min-block-size: 1.5rem;
		margin: 0;
	}
	.done {
		display: grid;
		gap: var(--space-3);
		justify-items: start;
	}
	.limit {
		display: inline-flex;
		gap: var(--space-2);
		align-items: center;
		color: var(--c-muted);
	}
	select,
	input[type='search'] {
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.filters {
		display: flex;
		gap: var(--space-2);
		flex-wrap: wrap;
	}
	.words {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--space-2);
	}
	.words li {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		background: var(--c-surface);
	}
	.w {
		display: grid;
		flex: 1;
		min-inline-size: 0;
	}
	.st {
		inline-size: 2rem;
		text-align: center;
		font-weight: 700;
	}
	kbd {
		color: var(--c-muted);
	}
</style>
