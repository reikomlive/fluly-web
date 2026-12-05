<script lang="ts">
	import type { Component } from 'svelte';
	import { goto } from '$app/navigation';
	import { cardImage, isTextCard, previewOf, type LessonCard } from '$lib/domain/card';
	import { i18n } from '$lib/state/i18n.svelte';
	import { lessonHref, type ListRef } from '$lib/domain/playlist';
	import { episodesOf, isSeriesText, isSeriesVideo } from '$lib/domain/series';
	import { session } from '$lib/state/session.svelte';
	import { knownWords } from './known.svelte';
	import { loadSeriesEpisodes } from './catalog-client';
	import { isTatoebaCard } from '$lib/domain/tatoeba-id';
	import { cardInfo, isInfoCard } from '$lib/domain/card-info';

	let { card, pool, list, community = false, onupdate, onremove }: { card: LessonCard; /** A card of the community row: any lesson that is not a video or audio is a text card there (community_lessons_preview_section.dart). */ community?: boolean; /** The playlist this card is listed in: the lesson opens with it beside the reader. */ list?: ListRef; /** The lessons loaded around this card: a video series card lists its episodes from them (showPlaylistBottomSheet). */ pool?: readonly LessonCard[]; onupdate?: (id: string, patch: Partial<LessonCard>) => void; onremove?: (id: string) => void } = $props();
	const t = i18n.t;
	// The ⋮ menu (favorite, playlist, share, publish, delete) is loaded the first time it is opened.
	let Options = $state<Component<any> | null>(null);
	let menuOpen = $state(false);
	let moreBtn: HTMLButtonElement;
	async function openMenu() {
		Options ??= (await import('../library/LessonOptions.svelte')).default;
		menuOpen = true;
	}
	function closeMenu() {
		menuOpen = false;
		queueMicrotask(() => (moreBtn?.isConnected ? moreBtn : document.querySelector<HTMLElement>('[data-testid="lesson-card"]'))?.focus());
	}
	// A video that belongs to a series opens the first episode of the series and starts it (the episodes are the reader's playlist panel);
	// with a single episode, or a click with a modifier key, the link works as a link. Client navigation keeps the click's user activation, so playback may start.
	let tileEl: HTMLAnchorElement;
	// A text lesson of a series does the same (Flutter's openPlaylistFirstLesson for a Guided Lessons card, a course or a book series); a Tatoeba card has its own.
	const series = $derived(pool !== undefined && (isSeriesVideo(card) || isSeriesText(card, isTextCard(card, community))));
	// The episodes come from the series' own file (the pool is only a sample of the catalog, so it may lack the first episode); the pool
	// lists them for a series with no file.
	async function openSeries(e: MouseEvent) {
		if (!series || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		let episodes = card.seriesId ? await loadSeriesEpisodes(card.language, card.seriesId) : [];
		if (episodes.length < 2 && pool) episodes = episodesOf(card, pool);
		void goto(lessonHref(episodes.length < 2 ? card.id : episodes[0].id, null, episodes.length >= 2));
	}
	// A text lesson (and a Tatoeba playlist) is Flutter's TextLessonCard (title, the start of the text, "% known"), not a thumbnail card: isTextCard
	// holds the app's rule. A Tatoeba card opens the first part with the playlist and starts it (openPlaylistFirstLesson); a playlist of one part
	// opens that lesson.
	const text = $derived(isTextCard(card, community));
	const tatoeba = $derived(isTatoebaCard(card));
	// The start of the text: stored on the card, else cut from the text the card carries; a snapshot card without either (until the next sync)
	// shows its tags, so the card is never an empty box.
	const preview = $derived(card.preview ?? previewOf(card.text ?? ''));
	// A text card without lesson text (the Firestore snapshot keeps none) shows what the card knows instead: topic, level, genre, tags, length.
	const infoMode = $derived(isInfoCard(card));
	const info = $derived(cardInfo(card));
	const lengthText = $derived(
		info.words === null ? '' : [t('{count} words', { count: info.words.toLocaleString(i18n.locale) }), info.minutes === null ? '' : t('{minutes} min read', { minutes: info.minutes })].filter(Boolean).join(' \u00b7 ')
	);
	const levelText = $derived(info.code && info.band ? `${info.code} \u00b7 ${t(info.band)}` : info.band ? t(info.band) : card.difficulty);
	async function openTatoeba(e: MouseEvent) {
		if (!tatoeba || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		const { loadTatoebaSet } = await import('./tatoeba-client');
		const set = await loadTatoebaSet(session.profile?.nativeLanguage || 'en', card.language);
		const episodes = (card.seriesId && set?.bySeries[card.seriesId]) || [];
		void goto(lessonHref(episodes.length < 2 ? card.id : episodes[0].id, null, episodes.length >= 2));
	}
	const kind = $derived(card.mediaKind === 'video' ? 'Video' : card.mediaKind === 'none' ? 'Reading' : 'Audio');
	// "% known" and new words (text_lesson_card.dart), for signed-in learners once the card is near the screen.
	$effect(() => knownWords.watch(tileEl, card));
	const known = $derived(knownWords.stats(card.id));
	const minutes = $derived(card.durationSeconds ? Math.max(1, Math.round(card.durationSeconds / 60)) : null);
	// The picture has arrived (or failed): stop the shimmer and fade it in. Kept in state, not set on the element by hand, so the
	// `[data-ready]` styles are in the template (Svelte drops scoped selectors it cannot see used) and a new card starts again.
	const image = $derived(cardImage(card));
	let readyFor = $state<string | null>(null);
	const ready = $derived(image !== null && readyFor === image);
	/** A cached picture can finish before the load listener is attached: check `complete` when the element mounts. */
	function watchLoad(img: HTMLImageElement) {
		if (img.complete) readyFor = img.getAttribute('src');
	}
</script>

{#snippet knownBlock()}
	{#if known}
		<span class="known" data-testid="card-known">
			<span class="pct">{t('{percent}% known', { percent: known.percent })}</span>
			<span class="bar" aria-hidden="true"><span class="fill" style:inline-size={`${known.ratio * 100}%`}></span></span>
			<span class="new">{t('{count} New', { count: known.newCount })}</span>
		</span>
	{/if}
{/snippet}

<div class="wrap">
<a class="tile" href={lessonHref(card.id, list ?? null)} bind:this={tileEl} onclick={tatoeba ? openTatoeba : openSeries} data-testid="lesson-card" data-text={text ? '' : undefined}>
	{#if text}
		{#if infoMode}
		<span class="body infobody" data-testid="card-info">
			<span class="top">
				<span class="title">{card.title}</span>
				{#if info.topic}<span class="lead" data-testid="card-topic">{info.topic}</span>{/if}
				<span class="meta">
					<span class="pill" data-testid="card-level">{levelText}</span>
					{#if info.genre}<span class="genre" data-testid="card-genre">{t(info.genre)}</span>{/if}
				</span>
				{#if info.tags.length}
					<span class="tags" data-testid="card-tags">{#each info.tags as tag (tag)}<span class="chip">{tag}</span>{/each}</span>
				{/if}
			</span>
			<span class="bottom">
				{#if info.part !== null || info.words !== null}
					<span class="facts">
						{#if info.part !== null}<span class="part" data-testid="card-part"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 7h12M4 12h12M4 17h7M17 13v6l4-3z" /></svg>{t('Part {number}', { number: info.part })}</span>{/if}
						{#if info.words !== null}<span class="length" data-testid="card-length">{lengthText}</span>{/if}
					</span>
				{/if}
				{@render knownBlock()}
			</span>
		</span>
		{:else}
		<span class="body textbody">
			<span class="title">{card.title}</span>
			<span class="preview" data-testid="card-preview">{preview}</span>
			{#if card.genre === 'short_story'}<span class="story-badge">Short Story</span>{/if}
			{@render knownBlock()}
		</span>
		{/if}
	{:else}
	<span class="thumb" data-ready={ready ? '' : undefined}>
		{#if image}<img src={image} alt="" loading="lazy" decoding="async" width="320" height="180" use:watchLoad onload={() => (readyFor = image)} onerror={() => (readyFor = image)} />{/if}
		<span class="badge-kind" aria-hidden="true">{kind}</span>
		{#if series}<span class="badge-part" data-testid="series-badge"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 7h12M4 12h12M4 17h7M17 13v6l4-3z" /></svg>{t('Part {number}', { number: card.seriesIndex ?? '?' })}</span>{/if}
	</span>
	<span class="body">
		<span class="title">{card.title}</span>
		<span class="meta">
			<span class="pill">{card.difficulty}</span>
			{#if minutes}<span class="dur">{minutes} min</span>{/if}
		</span>
		{#if known}
			<span class="known" data-testid="card-known">
				<span class="pct">{t('{percent}% known', { percent: known.percent })}</span>
				<span class="bar" aria-hidden="true"><span class="fill" style:inline-size={`${known.ratio * 100}%`}></span></span>
				<span class="new">{t('{count} New', { count: known.newCount })}</span>
			</span>
		{/if}
	</span>
	{/if}
</a>
<button type="button" class="more" bind:this={moreBtn} aria-label={t('Options for {name}', { name: card.title })} aria-haspopup="dialog" onclick={openMenu} data-testid="lesson-menu">
	<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
</button>
</div>
{#if menuOpen && Options}
	<Options {card} uid={session.user?.uid ?? null} onclose={closeMenu} {onupdate} {onremove} />
{/if}

<style>
	.wrap {
		position: relative;
		display: grid;
		min-inline-size: 0;
		transition: transform var(--duration-base) var(--ease-out);
	}
	.wrap:hover {
		transform: translateY(-4px);
	}
	.wrap:active {
		transform: translateY(-1px) scale(0.99);
	}
	.more {
		position: absolute;
		inset-block-start: var(--space-2);
		inset-inline-end: var(--space-2);
		display: grid;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		color: #ffffff;
		background: rgba(18, 16, 48, 0.72);
		backdrop-filter: blur(6px);
		border: 1px solid rgba(255, 255, 255, 0.2);
		border-radius: 50%;
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out), transform var(--duration-fast) var(--ease-out);
	}
	.more:hover {
		background: rgba(18, 16, 48, 0.9);
		transform: scale(1.06);
	}
	.more:focus-visible {
		outline: 3px solid #ffffff;
		outline-offset: 2px;
		box-shadow: 0 0 0 5px var(--c-focus);
	}
	@media (prefers-reduced-motion: reduce) {
		.wrap,
		.more {
			transition: none;
		}
		.wrap:hover,
		.wrap:active {
			transform: none;
		}
	}
	.tile {
		display: grid;
		grid-template-rows: auto 1fr;
		inline-size: 100%;
		color: var(--c-text);
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		box-shadow: var(--c-shadow);
		transition:
			transform var(--duration-base) var(--ease-out),
			box-shadow var(--duration-base) var(--ease-out),
			border-color var(--duration-fast) var(--ease-out);
	}
	.tile:hover {
		border-color: var(--c-border-strong);
		box-shadow: var(--c-shadow-hover);
	}
	.thumb {
		position: relative;
		display: block;
		aspect-ratio: 16 / 9;
		background: var(--c-surface-subtle);
		overflow: hidden;
	}
	/* Until the picture arrives: a soft shimmer (a transformed highlight, no repaint) and a fade-in once it is there. */
	.thumb:has(img):not([data-ready])::before {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--c-surface) 70%, transparent), transparent);
		transform: translateX(-100%);
		animation: thumb-shine 1.4s ease-in-out infinite;
	}
	.thumb img {
		opacity: 0;
		transition: opacity 220ms ease-out;
	}
	.thumb[data-ready] img {
		opacity: 1;
	}
	@keyframes thumb-shine {
		to {
			transform: translateX(100%);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.thumb::before {
			animation: none !important;
		}
		.thumb img {
			transition: none;
		}
	}
	img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
		display: block;
		transition: transform var(--duration-base) var(--ease-out);
	}
	.tile:hover img {
		transform: scale(1.04);
	}
	.badge-kind {
		position: absolute;
		inset-block-end: var(--space-2);
		inset-inline-start: var(--space-2);
		padding: 0.2rem 0.55rem;
		font-size: 0.72rem;
		font-weight: 700;
		letter-spacing: 0.03em;
		color: #ffffff;
		background: rgba(18, 16, 48, 0.78);
		backdrop-filter: blur(6px);
		border: 1px solid rgba(255, 255, 255, 0.16);
		border-radius: 999px;
	}
	.badge-part {
		position: absolute;
		inset-block-end: var(--space-2);
		inset-inline-end: var(--space-2);
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		padding: 0.2rem 0.55rem;
		font-size: 0.72rem;
		font-weight: 700;
		color: #ffffff;
		background: rgba(18, 16, 48, 0.8);
		border: 1px solid rgba(255, 255, 255, 0.3);
		border-radius: 0.4rem;
	}
	.badge-part svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.body {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-4) var(--space-4);
		align-content: space-between;
	}
	.title {
		font-weight: 700;
		font-size: 0.975rem;
		line-height: 1.35;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
	}
	/* The text card: the sentences read like the lesson's text, fading out at the bottom (text_lesson_card.dart). */
	.tile[data-text] {
		grid-template-rows: 1fr;
		min-block-size: 14.5rem;
	}
	.textbody {
		grid-template-rows: auto 1fr auto;
	}
	.textbody .title {
		padding-inline-end: 2.5rem;
	}
	.preview {
		color: var(--c-muted);
		font-size: 0.8125rem;
		line-height: 1.4;
		display: -webkit-box;
		/* Fills the card like Flutter's TextLessonCard (the whole text, faded at the bottom). */
		-webkit-line-clamp: 9;
		line-clamp: 9;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
		/* TextOverflow.fade: the last line fades out. */
		mask-image: linear-gradient(to bottom, #000 62%, transparent);
	}
	/* The info card: the lead line and the chips on top, the length and "% known" at the bottom, so the card is filled and balanced. */
	.infobody {
		grid-template-rows: 1fr auto;
		gap: var(--space-3);
	}
	.top,
	.bottom {
		display: grid;
		gap: var(--space-2);
		align-content: start;
		min-inline-size: 0;
	}
	.bottom {
		align-content: end;
	}
	/* The lead starts below the ⋮ button, which hangs into the top right corner. */
	.infobody .title {
		padding-inline-end: 2.5rem;
		min-block-size: 1.75rem;
	}
	.lead {
		font-size: 1rem;
		font-weight: 500;
		line-height: 1.4;
		color: var(--c-text);
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
	}
	.meta {
		flex-wrap: wrap;
	}
	.genre {
		text-transform: none;
		font-weight: 600;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) 0.375rem;
	}
	.chip {
		padding: 0.0625rem 0.5rem;
		font-size: 0.75rem;
		color: var(--c-muted);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		overflow-wrap: anywhere;
	}
	.facts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-1) var(--space-3);
		font-size: 0.8125rem;
		color: var(--c-muted);
	}
	.part {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-weight: 700;
		color: var(--c-text);
	}
	.part svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.story-badge {
		justify-self: start;
		padding: 0.125rem 0.4rem;
		font-size: 0.625rem;
		font-weight: 700;
		color: var(--c-text);
		background: rgba(245, 124, 0, 0.18);
		border-radius: 4px;
	}
	.meta {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--c-muted);
		font-size: 0.8125rem;
		text-transform: capitalize;
	}
	.pill {
		padding: 0.125rem 0.5rem;
		font-weight: 600;
		color: var(--c-text);
		background: var(--c-accent-soft);
		border-radius: 999px;
	}
	.dur {
		font-weight: 500;
	}
	.known {
		display: grid;
		grid-template-columns: auto minmax(2rem, 1fr);
		align-items: center;
		gap: 2px var(--space-2);
		font-size: 0.75rem;
		font-weight: 700;
	}
	.pct {
		color: var(--c-known);
	}
	.bar {
		block-size: 6px;
		background: var(--c-border);
		border-radius: 999px;
		overflow: hidden;
	}
	.fill {
		display: block;
		block-size: 100%;
		background: var(--c-known);
		border-radius: inherit;
		transition: inline-size var(--duration-base) var(--ease-out);
	}
	.new {
		grid-column: 1 / -1;
		font-weight: 600;
		color: var(--c-new);
	}
	@media (prefers-reduced-motion: reduce) {
		.fill {
			transition: none;
		}
	}
</style>
