<script lang="ts" module>
	// Set when a row of the playlist sheet was chosen: the next lesson page (a new reader) gives focus back to the Playlist button.
	let refocusToggle = false;
</script>

<script lang="ts">
	// Client-side enhancement of the server-rendered lesson text: playback, word taps, highlights,
	// keyboard navigation, sign-in. Everything heavy is a dynamic import.
	import { onMount, tick, untrack } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { lessonHref, parseListRef } from '$lib/domain/playlist';
	import { parseTatoebaId } from '$lib/domain/tatoeba-id';
	import type { LessonView } from '$lib/domain/lesson-view';
	import { generateCleanId } from '$lib/domain/language';
	import { i18n } from '$lib/state/i18n.svelte';
	import { track } from '$lib/analytics/lite';
	import { nowPlaying } from '$lib/state/now-playing.svelte';
	import { readSignedInHint } from '$lib/state/hint';
	import { session } from '$lib/state/session.svelte';
	import { persistReadingMode, persistSentenceMode, preferences } from '$lib/state/preferences.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { ReaderController } from './reader.svelte';
	import SentenceTranslation from './SentenceTranslation.svelte';
	import { tatoebaTranslation } from '$lib/domain/tatoeba-translation';
	import CompletionBlock from './CompletionBlock.svelte';
	import VocabBanner from './VocabBanner.svelte';
	import { WordHighlighter } from './highlights';
	import { hitWord, rangeFor, wordTokens } from './word-hit';
	import { shouldShowReaderTutorial } from '$lib/domain/tutorial';
	import { browserPrefs } from '$lib/storage/prefs';
	import { practiceLabel, selectChecks } from '$lib/domain/podcast-study';

	let { view, onActive, onTimed }: { view: LessonView; onActive: (i: number) => void; onTimed?: (t: { chunks: string[]; starts: number[]; ends: number[] }) => void } = $props();
	const t = i18n.t;

	// Same lesson reopened while its audio plays in the now-playing bar: take it back, still playing.
	const reclaimed = nowPlaying.reclaim(view.id);
	if (!reclaimed && view.mediaKind !== 'none') nowPlaying.stopForOtherLesson(view.id);
	const reader = new ReaderController(view, {
		mediaContainer: () => document.querySelector<HTMLElement>('[data-media]'),
		isWide: () => window.innerWidth > 900,
		onActive: (i) => {
			onActive(i);
			scrollActive(i);
		}
	}, reclaimed);
	const pb = reader.playback;

	let textEl: HTMLElement | null = null;
	let highlighter: WordHighlighter | null = null;
	let WordCard = $state<typeof import('../vocab/WordCard.svelte').default | null>(null);
	let SignInDialog = $state<typeof import('../auth/SignInDialog.svelte').default | null>(null);
	let NoticeDialog = $state<typeof import('./NoticeDialog.svelte').default | null>(null);
	let HelpDialog = $state<typeof import('./HelpDialog.svelte').default | null>(null);
	let helpOpen = $state(false);
	// Podcast practice (PodcastPracticeButton): the checks come from the lesson metadata, else the transcript; the dialog loads on first use.
	let PodcastPractice = $state<typeof import('./PodcastPractice.svelte').default | null>(null);
	let practiceOpen = $state(false);
	const practiceChecks = $derived(
		view.podcast ? selectChecks(view.podcast, view.starts && view.ends ? view.chunks.map((text, i) => ({ text, start: view.starts![i], end: view.ends![i] })) : []) : []
	);
	async function openPractice() {
		pb.pause();
		PodcastPractice ??= (await import('./PodcastPractice.svelte')).default;
		practiceOpen = true;
	}
	// Lesson speaking practice (ContentSpeakingPracticeScreen): the dialog loads on first use; `?speak=1` (the Today plan: `?speak=single`) opens it on arrival.
	let SpeakingPractice = $state<typeof import('../speaking/SpeakingPractice.svelte').default | null>(null);
	let speakingOpen = $state(false);
	let speakingSingle = $state(false);
	async function openSpeaking(single = false) {
		pb.pause();
		SpeakingPractice ??= (await import('../speaking/SpeakingPractice.svelte')).default;
		speakingSingle = single;
		speakingOpen = true;
	}
	// Cloze practice (_startClozePractice): the overlay and its session load when it is chosen in the tools sheet.
	let Cloze = $state<typeof import('./ClozeOverlay.svelte').default | null>(null);
	let cloze = $state.raw<import('./cloze.svelte').ClozeSession | null>(null);
	let clozeEl = $state<{ close(): void } | null>(null);
	let clozeTts: { speak(text: string, lang: string, rate?: number): Promise<boolean>; stop(): void } | null = null;
	async function startCloze() {
		if (view.chunks.length === 0) return;
		pb.pause();
		const [overlay, mod] = await Promise.all([import('./ClozeOverlay.svelte'), import('./cloze.svelte')]);
		const index = pb.activeIndex < 0 ? 0 : pb.activeIndex;
		if (pb.activeIndex < 0) pb.setActive(index);
		const session = new mod.ClozeSession(view.language);
		session.start(view.chunks);
		if (!session.build(view.chunks[index], index, view.starts?.[index] ?? null)) return;
		Cloze ??= overlay.default;
		cloze = session;
		await new Promise((r) => setTimeout(r, 150));
		void playCloze();
	}
	/** `_playClozeAudio`: the lesson audio from the sentence start (it keeps playing, as in Flutter), else the browser voice. */
	async function playCloze() {
		const challenge = cloze?.current;
		if (!challenge) return;
		if (pb.hasMedia && challenge.startTime !== null) {
			await pb.tapSentence(challenge.sentenceIndex);
			return;
		}
		clozeTts ??= new (await import('../playback/tts')).Tts();
		void clozeTts.speak(challenge.fullOriginalText, view.lang, 1);
	}
	/** `_nextClozeChallenge`: the sentence goes to the story, the next one is built (a sentence nothing can be built from is skipped). */
	async function clozeNext() {
		const session = cloze;
		if (!session) return;
		session.commit();
		let next = session.index + 1;
		for (; next < view.chunks.length; next++) {
			pb.setActive(next);
			if (session.build(view.chunks[next], next, view.starts?.[next] ?? null)) break;
		}
		if (next >= view.chunks.length) return clozeEl?.close() ?? exitCloze();
		await playCloze();
	}
	function exitCloze() {
		pb.pause();
		clozeTts?.stop();
		cloze?.reset();
		cloze = null;
	}
	// Reader tools (_openReaderTools) and the appearance sheet behind it: each loads the first time it is opened.
	let ReaderTools = $state<typeof import('./ReaderToolsSheet.svelte').default | null>(null);
	let toolsOpen = $state(false);
	let Appearance = $state<typeof import('./ReaderAppearance.svelte').default | null>(null);
	let appearanceOpen = $state(false);
	async function openTools() {
		const [mod] = await Promise.all([import('./ReaderToolsSheet.svelte'), reader.loadAutoMark()]);
		ReaderTools ??= mod.default;
		toolsOpen = true;
	}
	async function openAppearance() {
		Appearance ??= (await import('./ReaderAppearance.svelte')).default;
		appearanceOpen = true;
	}
	onMount(() => {
		const url = new URL(location.href);
		const speak = url.searchParams.get('speak');
		if (speak === null) return;
		url.searchParams.delete('speak');
		history.replaceState(history.state, '', url);
		void openSpeaking(speak === 'single');
	});
	// First-time guide (TutorialBloc): coach marks over the reader, only while the shared Flutter flags say the flow is active.
	let Coach = $state<typeof import('./ReaderTutorial.svelte').default | null>(null);
	let announce = $state('');
	// roving word cursor (keyboard)
	let cursor = { sentence: -1, word: -1 };

	function scrollActive(i: number): void {
		if (!textEl) return;
		const p = textEl.querySelector<HTMLElement>(`p[data-i="${i}"]`);
		const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.reduceMotion === 'true';
		p?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
	}

	async function loadCard() {
		WordCard ??= (await import('../vocab/WordCard.svelte')).default;
	}
	async function openSignIn() {
		void session.start(); // a signed-in person without a hint is found now, and the dialog closes itself
		SignInDialog ??= (await import('../auth/SignInDialog.svelte')).default;
		reader.signInOpen = true;
	}

	// notices need their dialog component
	$effect(() => {
		if (reader.notice && !NoticeDialog) void import('./NoticeDialog.svelte').then((m) => (NoticeDialog = m.default));
	});
	$effect(() => {
		if (helpOpen && !HelpDialog) void import('./HelpDialog.svelte').then((m) => (HelpDialog = m.default));
	});

	// The page swaps in the sentences of a subtitle file: the controller and the word colours follow.
	$effect(() => {
		const v = view;
		untrack(() => reader.setView(v));
		queueMicrotask(() => highlighter?.rescan());
	});

	// A lesson with a subtitle file and no transcript: fetch it (2 tries, 12 s each), then build timed sentences (reader_screen_web.dart:296-304).
	async function loadSubtitles(url: string): Promise<void> {
		textEl?.setAttribute('aria-busy', 'true');
		try {
			const { fetchSubtitles } = await import('$lib/domain/subtitles');
			const lines = await fetchSubtitles(url);
			onTimed?.({ chunks: lines.map((l) => l.text), starts: lines.map((l) => l.start), ends: lines.map((l) => l.end) });
		} catch {
			// Flutter logs and keeps the lesson's own text.
		} finally {
			textEl?.removeAttribute('aria-busy');
		}
	}

	// follow the session: start/stop the vocabulary listener, gates
	$effect(() => {
		void session.status;
		void session.user?.uid;
		void reader.syncVocabularyListener();
	});

	// recolour saved words whenever the vocabulary map changes
	$effect(() => {
		void reader.vocabulary;
		highlighter?.refresh();
	});

	// keep the active sentence mirrored in the DOM when playback moves it
	$effect(() => {
		pb.sentenceMode = preferences.sentenceMode;
	});

	// Sentence mode (SentenceModeView): the text shows only the active sentence, starting at the first one.
	$effect(() => {
		const on = preferences.sentenceMode;
		const el = document.getElementById('lesson-text');
		if (!el) return;
		if (on) {
			el.dataset.mode = 'sentence';
			if (untrack(() => pb.activeIndex) < 0 && view.chunks.length > 0) pb.setActive(0);
		} else delete el.dataset.mode;
	});
	// Listening mode (_isListeningMode, InteractiveTextDisplay.isObscured): every sentence is blurred with "Tap to Reveal" until it is tapped.
	// Not saved: it starts off with every lesson, as in Flutter. A sentence keeps its revealed state while the mode toggles; in sentence mode
	// each new sentence starts hidden again (the text changes, so `_isRevealed` resets).
	let listening = $state(false);
	$effect(() => {
		const on = listening;
		const el = document.getElementById('lesson-text');
		if (!el) return;
		if (on) {
			el.dataset.listening = '';
			el.style.setProperty('--reveal-label', JSON.stringify(t('Tap to Reveal')));
		} else if (el.hasAttribute('data-listening')) {
			delete el.dataset.listening;
			for (const p of el.querySelectorAll('p')) p.setAttribute('data-revealed', '');
		}
	});
	$effect(() => {
		void pb.activeIndex;
		if (untrack(() => listening && preferences.sentenceMode)) for (const p of document.querySelectorAll('#lesson-text p[data-revealed]')) p.removeAttribute('data-revealed');
	});
	/** A tap on a hidden sentence only reveals it. */
	function revealIfHidden(target: EventTarget | null): boolean {
		if (!listening) return false;
		const p = (target as HTMLElement | null)?.closest<HTMLElement>('#lesson-text p[data-i]');
		if (!p || p.hasAttribute('data-revealed')) return false;
		p.setAttribute('data-revealed', '');
		getSelection()?.removeAllRanges();
		return true;
	}
	// A quick horizontal swipe on the sentence moves to the next or previous one (the Listener in _buildSentenceModeBody).
	let swipe: { x: number; y: number; t: number } | null = null;
	function onSwipeStart(e: PointerEvent): void {
		swipe = preferences.sentenceMode ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
	}
	/** True when the pointer-up ends a swipe (then it is not a tap, a word or a phrase). */
	function endSwipe(e: PointerEvent): boolean {
		if (!swipe) return false;
		const dx = e.clientX - swipe.x;
		const dy = e.clientY - swipe.y;
		const quick = performance.now() - swipe.t < 300;
		swipe = null;
		if (!quick || Math.abs(dx) <= 50 || Math.abs(dy) >= 40) return false;
		getSelection()?.removeAllRanges();
		pb.step((dx < 0) !== (view.dir === 'rtl') ? 1 : -1);
		return true;
	}

	// The video frame: pinned at the top, collapsible from the bar (reading mode); hiding it keeps the audio playing.
	let mediaEl = $state<HTMLElement | null>(null);
	// The player bar can shrink to a round button in the bottom start corner; the choice is kept for the next lesson.
	const BAR_MIN_KEY = 'fluly_web.player_minimized';
	let barMin = $state(false);
	async function setBarMin(v: boolean): Promise<void> {
		barMin = v;
		try {
			if (v) localStorage.setItem(BAR_MIN_KEY, '1');
			else localStorage.removeItem(BAR_MIN_KEY);
		} catch {
			// storage blocked: the choice lasts for this page only
		}
		await tick();
		barEl.querySelector<HTMLElement>(v ? '[data-testid="bar-restore"]' : '[data-testid="bar-minimize"]')?.focus();
	}
	let videoHidden = $state(true);
	// Fullscreen subtitles (Flutter's custom fullscreen layer, not the browser API): the video fills the page and the active sentence sits over it
	// as a caption. Pure CSS on the same elements, driven by two attributes on <html>. The Captions switch (_showSubtitles, default on) lives in the tools sheet.
	const CAPTIONS_KEY = 'fluly_web.captions';
	let fullscreen = $state(false);
	let captions = $state(true);
	const hasVideoFrame = $derived(view.mediaKind === 'video' || view.mediaKind === 'youtube-audio');
	const canCaption = $derived(view.mediaKind !== 'none' && view.chunks.length > 0);
	try {
		captions = localStorage.getItem(CAPTIONS_KEY) !== '0';
	} catch {
		// storage blocked: the default stays
	}
	function setCaptions(v: boolean): void {
		captions = v;
		try {
			if (v) localStorage.removeItem(CAPTIONS_KEY);
			else localStorage.setItem(CAPTIONS_KEY, '0');
		} catch {
			// storage blocked: the choice lasts for this page only
		}
	}
	$effect(() => {
		const root = document.documentElement;
		root.toggleAttribute('data-reader-fs', fullscreen);
		root.toggleAttribute('data-reader-nocaps', !captions);
		return () => {
			root.removeAttribute('data-reader-fs');
			root.removeAttribute('data-reader-nocaps');
		};
	});
	// Desktop media workspace (wide screens, video lessons): the video with the active sentence big below it. Layout is CSS on an <html> attribute.
	$effect(() => {
		if (!hasVideoFrame) return;
		const root = document.documentElement;
		root.setAttribute('data-reader-ws', '');
		return () => root.removeAttribute('data-reader-ws');
	});
	// While the video plays (and is shown), the CSS widens it on desktop; only the container resizes, the player stays mounted.
	$effect(() => {
		const on = hasVideoFrame && pb.playing && !videoHidden;
		document.documentElement.toggleAttribute('data-reader-playing', on);
		return () => document.documentElement.removeAttribute('data-reader-playing');
	});
	// The article's header shares the top line with these buttons: it needs their real width (they differ with the account state and the lesson).
	let accountEl = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!accountEl) return;
		const root = document.documentElement;
		const el = accountEl;
		const ro = new ResizeObserver(() => root.style.setProperty('--reader-account-w', `${el.getBoundingClientRect().width}px`));
		ro.observe(el);
		return () => {
			ro.disconnect();
			root.style.removeProperty('--reader-account-w');
		};
	});
	// The playlist beside the lesson (any kind of lesson): the one it was opened from (?list=), else the episodes of its series (video lessons).
	// A separate chunk, fetched only when there is something to list. `data-reader-list` tells the CSS to keep the reader centered clear of the column.
	let Panel = $state<typeof import('./PlaylistPanel.svelte').default | null>(null);
	let listCtx = $state.raw<import('./list-context').ListContext | null>(null);
	// "Next lesson" in the completion block: the next item of the playlist or series; with no list, a guest gets the next recommended lesson of
	// the saved language and level (looked up shortly before the block comes into view, from the bundled catalog).
	let guestNext = $state.raw<{ id: string; title: string } | null>(null);
	const listNext = $derived.by(() => {
		if (!listCtx) return null;
		const at = listCtx.items.findIndex((c) => c.id === view.id);
		const n = at >= 0 ? listCtx.items[at + 1] : null;
		return n ? { href: listCtx.hrefOf(n.id), title: n.title } : null;
	});
	const nextLesson = $derived(listNext ?? (guestNext ? { href: lessonHref(guestNext.id, null), title: guestNext.title } : null));
	onMount(() => {
		const el = document.querySelector('[data-testid="finish"]');
		if (!el || typeof IntersectionObserver === 'undefined') return;
		const io = new IntersectionObserver(
			(entries) => {
				if (!entries.some((e) => e.isIntersecting) || session.status === 'signed-in') return;
				io.disconnect();
				void import('./next-lesson').then((m) => m.findNextLesson(view)).then((n) => (guestNext = n)).catch(() => undefined);
			},
			{ rootMargin: '900px 0px' }
		);
		io.observe(el);
		return () => io.disconnect();
	});
	// From 1100px the list is a column beside the reader that the Playlist button collapses or expands (remembered); below it the button opens it as a sheet.
	let wide = $state(false);
	let listCollapsed = $state(false);
	let sheetOpen = $state(false);
	const LIST_KEY = 'fluly.web.readerPlaylist';
	function toggleList(): void {
		if (wide) {
			listCollapsed = !listCollapsed;
			try {
				localStorage.setItem(LIST_KEY, listCollapsed ? 'collapsed' : 'shown');
			} catch {
				/* private mode: the choice lasts for this page */
			}
		} else sheetOpen = !sheetOpen;
	}
	// A row chosen in the sheet navigates; the router then resets focus to the page, so the Playlist button of the new lesson takes it back.
	$effect(() => {
		if (!listCtx || !refocusToggle) return;
		refocusToggle = false;
		setTimeout(() => document.querySelector<HTMLElement>('[data-testid="playlist-toggle"]')?.focus(), 50);
	});
	$effect(() => {
		if (!listCtx || fullscreen || !wide) return;
		const root = document.documentElement;
		root.setAttribute('data-reader-list', '');
		return () => root.removeAttribute('data-reader-list');
	});
	onMount(() => {
		const mq = matchMedia('(min-width: 1100px)');
		wide = mq.matches;
		const onwide = (e: MediaQueryListEvent) => (wide = e.matches);
		mq.addEventListener('change', onwide);
		try {
			listCollapsed = ['collapsed', 'hidden'].includes(localStorage.getItem(LIST_KEY) ?? ''); // 'hidden' is the old value of the former hide button
		} catch {
			/* default: expanded */
		}
		const ref = parseListRef(page.url.searchParams);
		if (!ref && !hasVideoFrame && !view.seriesId && !parseTatoebaId(view.id)) return () => mq.removeEventListener('change', onwide);
		void import('./list-context')
			.then((m) => m.resolveListContext({ lessonId: view.id, lang: view.lang, ref, isVideo: hasVideoFrame, seriesId: view.seriesId, fallbackTitle: (k) => (k === 'series' ? t('Series Playlist') : t('Playlist')) }))
			.then(async (ctx) => {
				if (!ctx) return;
				Panel = (await import('./PlaylistPanel.svelte')).default;
				listCtx = ctx;
			})
			.catch(() => undefined);
		return () => mq.removeEventListener('change', onwide);
	});
	// Fullscreen is the page layout (data-reader-fs) plus the browser's real fullscreen where it is available (tabs, address bar and bookmarks go);
	// when the browser refuses or has none (iPhone Safari has no element fullscreen) the page layout alone is the fullscreen.
	type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
	type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
	const realFullscreen = () => ((document as FsDoc).fullscreenElement ?? (document as FsDoc).webkitFullscreenElement) != null;
	function enterRealFullscreen(): void {
		const el = document.documentElement as FsEl;
		try {
			const done = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.();
			if (done && typeof (done as Promise<void>).catch === 'function') (done as Promise<void>).catch(() => undefined);
		} catch {
			// refused or unavailable: the in-page fullscreen stays
		}
	}
	function leaveRealFullscreen(): void {
		if (!realFullscreen()) return;
		try {
			const d = document as FsDoc;
			const done = d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.();
			if (done && typeof (done as Promise<void>).catch === 'function') (done as Promise<void>).catch(() => undefined);
		} catch {
			// already out
		}
	}
	function setFullscreen(on: boolean): void {
		fullscreen = on;
		if (on) {
			enterRealFullscreen();
			fsReading = videoHidden; // the video is needed for the duration: reading mode comes back on leaving
			showVideo();
			if (!pb.playing) void pb.toggle();
		} else leaveRealFullscreen();
	}
	function toggleFullscreen(): void {
		setFullscreen(!fullscreen);
	}
	// Esc or the browser's own exit leaves real fullscreen: the layout and the button follow. (Entering is only ever through setFullscreen.)
	$effect(() => {
		const onChange = () => {
			if (!realFullscreen()) fullscreen = false;
		};
		document.addEventListener('fullscreenchange', onChange);
		document.addEventListener('webkitfullscreenchange', onChange);
		return () => {
			document.removeEventListener('fullscreenchange', onChange);
			document.removeEventListener('webkitfullscreenchange', onChange);
			leaveRealFullscreen();
		};
	});
	// The player is never removed or display:none (that would stop YouTube): hidden, the frame sits off-screen at full size (reader.css) and is inert.
	$effect(() => {
		if (!mediaEl) return;
		mediaEl.toggleAttribute('data-collapsed', videoHidden);
		mediaEl.toggleAttribute('inert', videoHidden);
	});
	function showVideo(): void {
		videoHidden = false;
	}
	// Anything that starts playback (Play, a sentence tap, the space key) opens the video, unless the learner chose reading mode.
	$effect(() => {
		if (pb.playing && untrack(() => videoHidden && !preferences.readingMode)) showVideo();
	});
	// Reading mode (Flutter's isReadingView): the video collapses and the whole text shows. Unlike Flutter, the audio keeps playing: the toggle
	// neither pauses nor plays, so it resumes at the same time. The choice is kept for the next video lesson.
	function setReading(on: boolean): void {
		videoHidden = on;
		persistReadingMode(on);
	}
	function toggleVideo(): void {
		setReading(!videoHidden);
	}
	// Leaving fullscreen puts reading mode back when it was on before.
	let fsReading = false;
	$effect(() => {
		if (!fullscreen && fsReading) {
			fsReading = false;
			videoHidden = true;
		}
	});

	function selectionPhrase(): { text: string; rect: DOMRect; sentence: number } | null {
		const sel = getSelection();
		if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !textEl) return null;
		const range = sel.getRangeAt(0);
		if (!textEl.contains(range.commonAncestorContainer)) return null;
		const text = sel.toString().trim();
		if (text === '' || text.length > 200) return null;
		const p = (range.startContainer.parentElement ?? null)?.closest<HTMLElement>('p[data-i]');
		return { text, rect: range.getBoundingClientRect(), sentence: Number(p?.dataset.i ?? 0) };
	}

	function onPointerUp(e: PointerEvent): void {
		if (!textEl || e.button > 0) return;
		if (endSwipe(e)) return;
		if (revealIfHidden(e.target)) return;
		const phrase = selectionPhrase();
		if (phrase) {
			void loadCard();
			void reader.handlePhrase(phrase.text, phrase.rect, phrase.sentence);
			return;
		}
		const hit = hitWord(e.clientX, e.clientY, textEl, view.lang);
		if (!hit) {
			// Not on a word: the sentence itself was tapped (seek and play, or speak it).
			const sentence = (e.target as HTMLElement | null)?.closest<HTMLElement>('p[data-i]');
			if (sentence && textEl.contains(sentence)) void pb.tapSentence(Number(sentence.dataset.i));
			return;
		}
		void loadCard();
		void reader.handleWordTap(hit);
	}

	// ---- keyboard: roving word cursor + shortcuts ----
	function paragraph(i: number): HTMLElement | null {
		return textEl?.querySelector<HTMLElement>(`p[data-i="${i}"]`) ?? null;
	}
	function drawCursor(): void {
		const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
		const p = paragraph(cursor.sentence);
		if (!registry || !p) return;
		const tok = wordTokens(p.textContent ?? '', view.lang)[cursor.word];
		if (!tok) {
			registry.delete('fluly-cursor');
			highlighter?.setCursor(null);
			return;
		}
		const r = rangeFor(p, tok.start, tok.end);
		const H = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
		if (r && H) {
			const h = new H(r) as { priority: number };
			h.priority = 1; // above the word tints
			registry.set('fluly-cursor', h);
			highlighter?.setCursor(p, tok.start, tok.end); // the accent box behind the word
		}
		announce = tok.text;
		p.scrollIntoView({ block: 'nearest' });
	}
	function moveWord(delta: number): void {
		if (cursor.sentence < 0) cursor = { sentence: Math.max(0, pb.activeIndex), word: delta > 0 ? -1 : 1 };
		const wordsIn = (i: number) => wordTokens(paragraph(i)?.textContent ?? '', view.lang).length;
		let { sentence, word } = cursor;
		word += delta;
		while (word >= wordsIn(sentence) && sentence < view.chunks.length - 1) {
			sentence += 1;
			word = 0;
		}
		while (word < 0 && sentence > 0) {
			sentence -= 1;
			word = wordsIn(sentence) - 1;
		}
		word = Math.max(0, Math.min(word, Math.max(0, wordsIn(sentence) - 1)));
		cursor = { sentence, word };
		drawCursor();
	}
	function openCursorCard(): void {
		const p = paragraph(cursor.sentence);
		if (!p) return;
		const tok = wordTokens(p.textContent ?? '', view.lang)[cursor.word];
		const range = tok && rangeFor(p, tok.start, tok.end);
		if (!tok || !range) return;
		if (revealIfHidden(p)) return;
		void loadCard();
		void reader.handleWordTap({
			sentenceIndex: cursor.sentence,
			word: tok.text,
			cleanId: generateCleanId(tok.text),
			rect: range.getBoundingClientRect()
		});
	}
	function onTextKey(e: KeyboardEvent): void {
		switch (e.key) {
			case 'ArrowRight':
				moveWord(document.dir === 'rtl' || view.dir === 'rtl' ? -1 : 1);
				break;
			case 'ArrowLeft':
				moveWord(document.dir === 'rtl' || view.dir === 'rtl' ? 1 : -1);
				break;
			case 'ArrowDown':
				cursor = { sentence: Math.min(view.chunks.length - 1, Math.max(0, cursor.sentence) + 1), word: 0 };
				drawCursor();
				break;
			case 'ArrowUp':
				cursor = { sentence: Math.max(0, cursor.sentence - 1), word: 0 };
				drawCursor();
				break;
			case 'Enter':
				if (cursor.sentence < 0) return;
				openCursorCard();
				break;
			default:
				return;
		}
		e.preventDefault();
	}
	function onDocKey(e: KeyboardEvent): void {
		const el = e.target as HTMLElement | null;
		if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
		if (e.ctrlKey || e.metaKey || e.altKey) return;
		if (e.key === 'Escape') {
			if (!reader.card && fullscreen) {
				setFullscreen(false);
				barEl.querySelector<HTMLElement>('[data-testid="fullscreen-toggle"]')?.focus();
				return;
			}
			if (reader.card) {
				reader.closeCard();
				textEl?.focus();
			}
			return;
		}
		if (el?.closest('dialog[open]')) return;
		if ((e.key === ' ' || e.key.toLowerCase() === 'k') && el?.tagName !== 'BUTTON') {
			e.preventDefault();
			void pb.toggle();
		} else if (e.key.toLowerCase() === 'j') pb.step(-1);
		else if (e.key.toLowerCase() === 'l') pb.step(1);
		else if (e.key === '?') helpOpen = true;
	}

	onMount(() => {
		preferences.init();
		void i18n.setLocale(preferences.uiLocale);
		textEl = document.getElementById('lesson-text');
		try {
			barMin = localStorage.getItem(BAR_MIN_KEY) === '1';
		} catch {
			barMin = false;
		}
		// The bar grows a row when there is a seek slider: the card, the toast and the end of the text keep clear of it.
		const root = document.documentElement;
		mediaEl = document.querySelector<HTMLElement>('.lesson [data-media]');
		const mediaObserver = mediaEl ? new ResizeObserver(() => root.style.setProperty('--lesson-media-h', `${mediaEl?.offsetHeight ?? 0}px`)) : null;
		if (mediaEl) mediaObserver?.observe(mediaEl);
		// The bar floats 0.75rem above the bottom edge: content clears the bar and that gap.
		const sizeBar = () => root.style.setProperty('--lesson-bar-h', `${barEl.offsetHeight + 12}px`);
		const barObserver = new ResizeObserver(sizeBar);
		barObserver.observe(barEl);
		sizeBar();
		if (reclaimed) onActive(pb.activeIndex);
		if (readSignedInHint()) {
			// Returning signed-in person: restore the session at idle.
			session.startOnIdle();
			void session.whenResolved().then(() => reader.onSessionResolved());
		} else {
			// No hint: a guest. Firebase Auth is not downloaded until something needs it.
			session.assumeGuest();
			void reader.onSessionResolved();
		}
		track('lessonStarted');
		if (shouldShowReaderTutorial(browserPrefs())) {
			// Flutter waits until the word, phrase and mode targets are rendered; the text is server rendered here, so a short delay is enough.
			setTimeout(() => void import('./ReaderTutorial.svelte').then((m) => (Coach = m.default)), 700);
		}
		track('language', { detail: view.lang });

		highlighter = new WordHighlighter(textEl as HTMLElement, view.lang, () => {
			const m = new Map<string, number>();
			for (const [id, item] of reader.vocabulary) m.set(id, item.status);
			return m;
		});
		highlighter.start();

		if (view.subtitleUrl && view.starts === null) void loadSubtitles(view.subtitleUrl);

		textEl?.addEventListener('pointerup', onPointerUp);
		textEl?.addEventListener('pointerdown', onSwipeStart);
		textEl?.addEventListener('keydown', onTextKey);
		document.addEventListener('keydown', onDocKey);
		const onHide = () => reader.persistProgress(true);
		// A hidden tab may never get a pagehide (a mobile browser can discard it): pending XP is sent as soon as the tab is hidden too.
		const onVisibility = () => document.visibilityState === 'hidden' && reader.flushXpOnHide();
		addEventListener('pagehide', onHide);
		document.addEventListener('visibilitychange', onVisibility);

		// Pre-warm playback code on hover/focus so the first Play is instant.
		return () => {
			textEl?.removeEventListener('pointerup', onPointerUp);
			textEl?.removeEventListener('pointerdown', onSwipeStart);
			mediaObserver?.disconnect();
			root.style.removeProperty('--lesson-media-h');
			textEl?.removeEventListener('keydown', onTextKey);
			document.removeEventListener('keydown', onDocKey);
			removeEventListener('pagehide', onHide);
			document.removeEventListener('visibilitychange', onVisibility);
			barObserver.disconnect();
			root.style.removeProperty('--lesson-bar-h');
			highlighter?.destroy();
			// Direct audio that is still playing moves to the now-playing bar instead of stopping.
			reader.destroy(nowPlaying.adopt(pb, () => reader.persistProgress()));
		};
	});
	// ?play=1 (Play all, a series opened from Home): start the lesson on arrival. Arriving by client navigation keeps the click's user activation, so
	// the browser allows it; if it still refuses, nothing starts and the play button is simply in its normal state.
	onMount(() => {
		if (!page.url.searchParams.has('play')) return;
		const url = new URL(location.href);
		url.searchParams.delete('play');
		replaceState(url, page.state);
		if (!pb.playing && (pb.hasMedia || pb.canSpeak)) void pb.toggle();
	});

	let videoTracked = false;
	$effect(() => {
		if (pb.playing && !videoTracked && (view.mediaKind === 'video' || view.mediaKind === 'youtube-audio')) {
			videoTracked = true;
			reader.videoStarted = true;
			track('videoStarted');
		}
	});

	/** CompletionInfoView: with every word explored the lesson is already complete and the button leaves; otherwise it completes it. */
	function finish() {
		if (reader.explored) {
			if (history.length > 1) history.back();
			else void import('$app/navigation').then((m) => m.goto('/'));
		} else void reader.markComplete();
	}

	const canPlay = $derived(pb.hasMedia || pb.canSpeak);
	const fmt = (s: number) => {
		const h = Math.floor(s / 3600);
		const m = Math.floor((s % 3600) / 60);
		const sec = String(Math.floor(s % 60)).padStart(2, '0');
		return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
	};
	// Seek slider: the lesson's own duration is known before the first Play, the player's once it has loaded.
	const total = $derived(pb.duration > 0 ? pb.duration : (view.durationSeconds ?? 0));
	let scrub = $state<number | null>(null);
	const shown = $derived(Math.min(total, scrub ?? pb.time));
	let barEl: HTMLElement;
	const RATES = [0.75, 1, 1.25, 1.5];

	// exposed to e2e tests (read only)
	$effect(() => {
		(window as unknown as { __flulyReader?: unknown }).__flulyReader = {
			get vocabularySize() {
				return reader.vocabulary.size;
			}
		};
	});
</script>

{#if preferences.sentenceMode && pb.activeIndex >= 0 && view.chunks[pb.activeIndex]}
	<SentenceTranslation text={view.chunks[pb.activeIndex]} index={pb.activeIndex} source={reader.lang} target={reader.nativeLanguage} known={tatoebaTranslation(view.nativeTranslations, reader.nativeLanguage, pb.activeIndex)} />
{/if}

<nav class="bar" class:min={barMin} aria-label={t('Lesson controls')} data-testid="lesson-bar" bind:this={barEl}>
	{#if barMin}
	<button type="button" class="restore" class:playing={pb.playing} onclick={() => setBarMin(false)} aria-label={t('Show player controls')} data-testid="bar-restore">
		{#if pb.playing}
			<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>
		{:else}
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h14M5 15h9" /><circle cx="18" cy="15" r="2" /></svg>
		{/if}
	</button>
	{:else}
	{#if canPlay && pb.hasMedia && total > 0}
		<div class="seek" data-testid="seek">
			<Button variant="quiet" class="jump" onclick={() => pb.seekBy(-10)} aria-label={t('Rewind 10 seconds')} data-testid="back10"><span aria-hidden="true">-10</span></Button>
			<span class="time" aria-hidden="true">{fmt(shown)}</span>
			<input
				class="slider"
				type="range"
				min="0"
				max={Math.floor(total)}
				step="1"
				value={Math.floor(shown)}
				aria-label={t('Seek')}
				aria-valuetext={`${fmt(shown)} / ${fmt(total)}`}
				oninput={(e) => (scrub = Number(e.currentTarget.value))}
				onchange={(e) => {
					void pb.seekTo(Number(e.currentTarget.value));
					scrub = null;
				}}
				data-testid="seek-slider"
			/>
			<span class="time" aria-hidden="true">{fmt(total)}</span>
			<Button variant="quiet" class="jump" onclick={() => pb.seekBy(10)} aria-label={t('Forward 10 seconds')} data-testid="fwd10"><span aria-hidden="true">+10</span></Button>
		</div>
	{/if}
	<div class="group">
		{#if canPlay}
			<Button variant="primary" onclick={() => pb.toggle()} aria-label={pb.playing ? t('Pause') : t('Play')} data-testid="play">
				<Icon name={pb.playing ? 'pause' : 'play'} />
				<span class="label">{pb.loading ? t('Loading...') : pb.playing ? t('Pause') : t('Play')}</span>
			</Button>
			{#if preferences.sentenceMode}
				<Button variant="quiet" onclick={() => pb.restartSentence()} aria-label={t('Restart Sentence')} data-testid="restart-sentence">
					<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" /></svg>
				</Button>
			{/if}
			<Button variant="quiet" onclick={() => pb.step(-1)} aria-label={t('Previous sentence')}><Icon name="prev" flip /></Button>
			{#if preferences.sentenceMode}
				<span class="count" data-testid="sentence-count">{Math.max(0, pb.activeIndex) + 1} / {view.chunks.length}</span>
			{/if}
			<Button variant="quiet" onclick={() => pb.step(1)} aria-label={t('Next sentence')}><Icon name="next" flip /></Button>
			{#if pb.hasMedia}
				<select
					class="rate"
					aria-label={t('Speed')}
					value={String(pb.rate)}
					onchange={(e) => pb.setRate(Number(e.currentTarget.value))}
				>
					{#each RATES as r (r)}<option value={String(r)}>{r}x</option>{/each}
				</select>
			{/if}
		{/if}
		{#if view.chunks.length > 1}
			<label class="mode" class:on={preferences.sentenceMode} data-tutorial="mode">
				<input
					type="checkbox"
					checked={preferences.sentenceMode}
					onchange={(e) => persistSentenceMode(e.currentTarget.checked)}
					aria-label={t('Sentence mode')}
					data-testid="sentence-mode"
				/>
				<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="10" rx="2.5" /><path d="M7 12h10" /></svg>
				<span class="label">{t('Sentence mode')}</span>
			</label>
		{/if}
		{#if mediaEl}
			<button
				type="button"
				class="mode readmode"
				class:on={videoHidden}
				onclick={toggleVideo}
				aria-pressed={videoHidden}
				disabled={fullscreen}
				aria-label={t('Reading mode')}
				title={videoHidden ? t('Switch to video') : t('Switch to reading')}
				data-testid="video-toggle"
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5C10.3 5.2 8 4.7 4 4.8v13c4-.1 6.3.4 8 1.7 1.7-1.3 4-1.8 8-1.7v-13c-4-.1-6.3.4-8 1.7ZM12 6.5v13" /></svg>
				<span class="label">{t('Reading mode')}</span>
			</button>
		{/if}
		{#if mediaEl && hasVideoFrame}
			<Button variant="quiet" onclick={toggleFullscreen} aria-pressed={fullscreen} aria-label={fullscreen ? t('Exit fullscreen') : t('Fullscreen')} data-testid="fullscreen-toggle">
				<svg class="line" viewBox="0 0 24 24" aria-hidden="true">{#if fullscreen}<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />{:else}<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />{/if}</svg>
			</Button>
		{/if}
		{#if canPlay}
			{#if pb.youtubeFallback && pb.youtubeId}
				<a href={`https://www.youtube.com/watch?v=${pb.youtubeId}`} target="_blank" rel="noopener noreferrer">{t('Open on YouTube')}</a>
			{/if}
			{#if pb.failed}<span role="status">{t('Playback is not available for this lesson.')}</span>{/if}
		{/if}
	</div>
	<div class="group end">
		<span class="keys"><Button variant="quiet" onclick={() => (helpOpen = true)} aria-label={t('Keyboard shortcuts')}><Icon name="keyboard" /></Button></span>
		<Button variant="quiet" onclick={() => setBarMin(true)} aria-label={t('Minimize player')} data-testid="bar-minimize">
			<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 9v9h9" /></svg>
		</Button>
	</div>
	{/if}
</nav>

<!-- Reading mode keeps the account at the top right of the page, opposite the way back; it scrolls away with the title. -->
<div class="account" data-session={session.status} bind:this={accountEl}>
	<Button variant="quiet" class="wl" onclick={() => openSpeaking()} aria-label={t('AI practice')} title={t('AI practice')} data-testid="speaking-open">
		<span class="lbl">{t('AI practice')}</span>
		<svg class="line ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
	</Button>
	{#if practiceChecks.length > 0}
		<Button variant="quiet" class="wl" onclick={openPractice} aria-label={t(practiceLabel(practiceChecks[0]))} title={t(practiceLabel(practiceChecks[0]))} data-testid="podcast-practice-open">
			<span class="lbl">{t(practiceLabel(practiceChecks[0]))}</span>
			<svg class="line ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8 12.5 3 3 5-6" /></svg>
		</Button>
	{/if}
	<Button variant="quiet" onclick={() => (listening = !listening)} aria-pressed={listening} aria-label={t('Listening mode')} data-testid="listening-toggle">
		<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8.5a6 6 0 0 1 12 0c0 3-2 4-3 6-.7 1.5-1 3.5-3.5 3.5a2.5 2.5 0 0 1-2.5-2.5" /><path d="M9 8.5a3 3 0 0 1 6 0" />{#if !listening}<path d="M3 3l18 18" />{/if}</svg>
	</Button>
	{#if listCtx && !fullscreen}
		<Button variant="quiet" onclick={toggleList} aria-label={t('Playlist')} aria-expanded={wide ? !listCollapsed : sheetOpen} aria-controls={wide ? 'playlist-body' : 'playlist-sheet'} data-testid="playlist-toggle">
			<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h13M3 12h9M3 18h7M15 13v7l6-3.5z" /></svg>
		</Button>
	{/if}
	<Button variant="quiet" onclick={openTools} aria-label={t('Reader tools')} aria-haspopup="dialog" data-testid="tools-open">
		<svg class="line" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>
	</Button>
	<!-- Signing out lives in Settings; the reader only offers Sign in to guests. -->
	{#if session.status === 'guest'}
		<nav aria-label={t('Account')}>
			<Button onclick={openSignIn} data-testid="sign-in">{t('Sign in')}</Button>
		</nav>
	{/if}
</div>

<CompletionBlock {reader} title={view.title} signedIn={session.status === 'signed-in'} next={nextLesson} onsignup={session.status === 'guest' ? () => void openSignIn() : undefined} hidden={preferences.sentenceMode && pb.activeIndex < view.chunks.length - 1} onfinish={finish} onspeak={() => openSpeaking()} />
{#if !preferences.sentenceMode}
	<VocabBanner unknown={reader.unknownCount} tapped={reader.tappedUnknownCount} explored={reader.explored} />
{/if}

<div class="visually-hidden" role="status" aria-live="polite">{announce}</div>

{#if reader.toast}
	<div class="toast" class:error={reader.toast.kind === 'error'} role={reader.toast.kind === 'error' ? 'alert' : 'status'} data-testid="toast">{reader.toast.text}</div>
{/if}

{#if WordCard && reader.card}
	<WordCard {reader} />
{/if}
{#if SignInDialog && reader.signInOpen}
	<SignInDialog onclose={() => (reader.signInOpen = false)} />
{/if}
{#if NoticeDialog && reader.notice}
	<NoticeDialog
		kind={reader.notice}
		onclose={() => (reader.notice = null)}
		onsignin={() => {
			reader.notice = null;
			void openSignIn();
		}}
	/>
{/if}
{#if Coach && textEl}
	<Coach {textEl} lang={view.lang} modeEl={() => document.querySelector<HTMLElement>('[data-tutorial="mode"]')} ondone={() => (Coach = null)} />
{/if}
{#if SpeakingPractice && speakingOpen}
	<SpeakingPractice {view} vocabulary={reader.vocabulary.values()} single={speakingSingle} onclose={() => (speakingOpen = false)} />
{/if}
{#if PodcastPractice && practiceOpen}
	<PodcastPractice {view} checks={practiceChecks} onclose={() => (practiceOpen = false)} />
{/if}

{#if ReaderTools && toolsOpen}
	<ReaderTools onclose={() => (toolsOpen = false)} onspeaking={() => openSpeaking()} onappearance={openAppearance} oncloze={view.chunks.length > 0 ? startCloze : undefined} {captions} oncaptions={canCaption ? setCaptions : undefined} reading={videoHidden} onreading={mediaEl && !fullscreen ? setReading : undefined} autoMark={reader.autoMarkMode} onautomark={(m) => void reader.setAutoMarkMode(m)} />
{/if}
{#if Panel && listCtx && !fullscreen}
	{#if wide}
		<Panel ctx={listCtx} lessonId={view.id} collapsed={listCollapsed} ontoggle={toggleList} />
	{:else if sheetOpen}
		<Panel ctx={listCtx} lessonId={view.id} variant="sheet" onchoose={() => (refocusToggle = true)} onclose={() => (sheetOpen = false)} />
	{/if}
{/if}
{#if Cloze && cloze}
	<Cloze bind:this={clozeEl} session={cloze} lang={view.lang} dir={view.dir} signedIn={session.status === 'signed-in'} onplay={playCloze} onnext={clozeNext} onclose={exitCloze} />
{/if}
{#if Appearance && appearanceOpen}
	<Appearance onclose={() => (appearanceOpen = false)} />
{/if}

{#if HelpDialog && helpOpen}
	<HelpDialog onclose={() => (helpOpen = false)} />
{/if}

<style>
	.toast {
		position: fixed;
		inset-inline: var(--space-4);
		inset-block-end: calc(var(--lesson-bar-h, 4.5rem) + 0.75rem);
		z-index: 40;
		inline-size: fit-content;
		max-inline-size: calc(100% - 2 * var(--space-4));
		margin-inline: auto;
		padding: var(--space-2) var(--space-4);
		color: #ffffff;
		background: #26235c;
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow-hover);
		overflow-wrap: anywhere;
		animation: toastIn var(--duration-base) var(--ease-out);
	}
	.toast.error {
		background: #7f1d1d;
	}
	@keyframes toastIn {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.toast {
			animation: none;
		}
	}
	/* A compact floating bar, as wide as the reading column. */
	.bar {
		position: fixed;
		inset-inline: 0;
		inset-block-end: calc(0.75rem + env(safe-area-inset-bottom, 0px));
		z-index: 20;
		box-sizing: border-box;
		inline-size: min(var(--reader-w, var(--measure)), calc(100% - 1rem));
		margin-inline: auto;
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem var(--space-2);
		align-items: center;
		justify-content: space-between;
		padding: 0.4rem 0.55rem;
		background: color-mix(in srgb, var(--c-surface-elevated) 90%, transparent);
		backdrop-filter: blur(16px) saturate(1.4);
		border: 1px solid var(--c-border);
		border-radius: 1.25rem;
		box-shadow:
			0 10px 30px rgba(10, 8, 30, 0.16),
			0 2px 6px rgba(10, 8, 30, 0.08);
	}
	.bar.min {
		inset-inline: calc(0.75rem + env(safe-area-inset-left, 0px)) auto;
		inline-size: auto;
		margin-inline: 0;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: none;
		backdrop-filter: none;
		box-shadow: none;
	}
	.restore {
		display: grid;
		place-items: center;
		inline-size: 3.25rem;
		block-size: 3.25rem;
		padding: 0;
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border: 0;
		border-radius: 50%;
		box-shadow:
			0 10px 26px rgba(10, 8, 30, 0.22),
			0 2px 6px rgba(10, 8, 30, 0.12);
		cursor: pointer;
		animation: fluly-pop 180ms ease-out;
	}
	.restore:hover {
		filter: brightness(1.08);
	}
	.restore:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 3px;
	}
	.restore svg {
		inline-size: 1.4rem;
		block-size: 1.4rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.2;
		stroke-linecap: round;
	}
	.eq {
		display: flex;
		gap: 3px;
		align-items: flex-end;
		block-size: 1.1rem;
	}
	.eq i {
		inline-size: 3px;
		block-size: 100%;
		background: currentColor;
		border-radius: 2px;
		transform-origin: bottom;
		animation: fluly-eq 0.9s ease-in-out infinite;
	}
	.eq i:nth-child(2) {
		animation-delay: -0.3s;
	}
	.eq i:nth-child(3) {
		animation-delay: -0.6s;
	}
	@keyframes fluly-eq {
		0%, 100% { transform: scaleY(0.35); }
		50% { transform: scaleY(1); }
	}
	@keyframes fluly-pop {
		from { transform: scale(0.6); opacity: 0; }
	}
	@media (prefers-reduced-motion: reduce) {
		.restore, .eq i { animation: none; }
	}
	.bar :global(.btn) {
		min-block-size: 2.375rem;
		min-inline-size: 2.375rem;
		padding-inline: 0.55rem;
		font-size: 0.875rem;
		border-radius: 0.8rem;
	}
	.bar :global(.btn.primary) {
		padding-inline: 0.75rem 1rem;
		border-radius: 999px;
	}
	.bar :global(svg) {
		inline-size: 1.15rem;
		block-size: 1.15rem;
	}
	.group {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		align-items: center;
	}
	.rate {
		min-block-size: 2.125rem;
		padding-inline: 0.45rem;
		font: inherit;
		font-size: 0.8125rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 0.7rem;
		cursor: pointer;
	}
	.mode {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
		min-block-size: 2.125rem;
		padding-inline: 0.5rem;
		font-size: 0.8125rem;
		font-weight: 600;
		border-radius: 0.7rem;
		cursor: pointer;
	}
	.mode:hover {
		background: var(--c-accent-soft);
	}
	button.readmode {
		color: inherit;
		font-family: inherit;
		background: transparent;
	}
	button.readmode:disabled {
		opacity: 0.45;
		cursor: default;
	}
	button.readmode.on:hover {
		background: var(--c-accent-grad, var(--c-accent));
	}
	button.readmode:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	/* A pill switch: the checkbox stays for keyboard and screen readers, the pill shows the state. */
	.mode input {
		position: absolute;
		opacity: 0;
		inline-size: 1px;
		block-size: 1px;
	}
	.mode {
		position: relative;
		border: 1px solid var(--c-border);
	}
	.mode svg {
		inline-size: 1.05rem;
		block-size: 1.05rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
	.mode.on {
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border-color: transparent;
	}
	.mode:has(input:focus-visible) {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.count {
		min-inline-size: 3.2rem;
		font-size: 0.8125rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		text-align: center;
		color: var(--c-muted);
	}
	.line {
		inline-size: 1.15rem;
		block-size: 1.15rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.time {
		min-inline-size: 2.6rem;
		color: var(--c-muted);
		font-size: 0.75rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}
	.seek {
		display: flex;
		flex: 1 0 100%;
		gap: 0.25rem;
		align-items: center;
		min-inline-size: 0;
		padding-block-end: 0.15rem;
		border-block-end: 1px solid var(--c-border);
	}
	.slider {
		flex: 1;
		min-inline-size: 0;
		block-size: 1.75rem;
		margin: 0;
		cursor: pointer;
		accent-color: var(--c-accent);
	}
	.seek :global(.btn.jump) {
		min-block-size: 2rem;
		min-inline-size: 2.25rem;
		padding-inline: 0.35rem;
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
	}
	.account {
		position: absolute;
		inset-block-start: var(--space-3);
		inset-inline-end: var(--space-3);
		z-index: 5;
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}
	/* Beside the fixed playlist panel the buttons sit left of it, not over its header. */
	@media (min-width: 1100px) {
		:global(html[data-reader-list]:not([data-reader-fs])) .account {
			inset-inline-end: calc(var(--reader-list-w) + var(--space-3));
		}
	}
	.account .ico {
		display: none;
	}
	.account :global(.btn) {
		min-block-size: 2.375rem;
		padding-inline: 0.85rem;
		font-size: 0.875rem;
		border-radius: 999px;
		background: var(--c-surface);
		border-color: var(--c-border);
		box-shadow: var(--c-shadow);
	}
	.account :global(.btn[aria-pressed='true']) {
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border-color: transparent;
	}
	/* Phones: the buttons that carry a word become icons (the word stays as the name and the tooltip), so the group fits beside the back pill at 320px. */
	@media (max-width: 480px) {
		.account {
			gap: 0.25rem;
		}
		.account :global(.btn.wl .lbl) {
			display: none;
		}
		.account :global(.btn.wl .ico) {
			display: block;
		}
		.account :global(.btn) {
			min-inline-size: 2.25rem;
			padding-inline: 0.5rem;
		}
		.account :global(.btn[data-testid='sign-in']) {
			padding-inline: 0.65rem;
		}
	}
	/* Listening mode: the sentence is blurred from behind, and the label sits above it unblurred. */
	:global(.lesson .text[data-listening] p:not([data-revealed])) {
		position: relative;
		user-select: none;
	}
	:global(.lesson .text[data-listening] p:not([data-revealed])::before) {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		backdrop-filter: blur(8px);
		background: color-mix(in srgb, var(--c-surface) 55%, transparent);
	}
	:global(.lesson .text[data-listening] p:not([data-revealed])::after) {
		content: var(--reveal-label, '');
		position: absolute;
		inset-block-start: 50%;
		inset-inline: 0;
		margin-inline: auto;
		inline-size: fit-content;
		translate: 0 -50%;
		padding: 0.25rem 0.9rem;
		color: #ffffff;
		font-size: 0.875rem;
		font-weight: 700;
		white-space: nowrap;
		background: #26235c;
		border-radius: 999px;
	}
	@media (max-width: 480px) {
		/* Phones: no keyboard, and the bar stays on one line. */
		.keys {
			display: none;
		}
		/* Everything on one line down to 320 px: tighter gaps, a narrow speed picker and counter. */
		.bar {
			gap: 0.15rem;
			padding-inline: 0.4rem;
		}
		.group {
			flex-wrap: nowrap;
			gap: 0.1rem;
		}
		/* sized from zero so the minimize group shares its line; the seek row (100%) still takes a line of its own */
		.group:not(.end) {
			flex: 1 1 0;
			min-inline-size: 0;
		}
		.bar :global(.btn) {
			min-inline-size: 2.125rem;
			padding-inline: 0.35rem;
		}
		.bar :global(.btn.primary) {
			padding-inline: 0.6rem;
		}
		.rate {
			inline-size: 3.1rem;
			padding-inline: 0.25rem;
		}
		.count {
			min-inline-size: 2.4rem;
		}
		.mode {
			padding-inline: 0.45rem;
		}
	}
	@media (max-width: 350px) {
		.bar :global(.btn) {
			min-inline-size: 1.95rem;
			padding-inline: 0.2rem;
		}
		.rate {
			inline-size: 2.8rem;
		}
		.count {
			min-inline-size: 2.1rem;
			font-size: 0.75rem;
		}
		.mode {
			padding-inline: 0.35rem;
		}
	}
	@media (max-width: 480px) {
		.label {
			display: none;
		}
	}
</style>
