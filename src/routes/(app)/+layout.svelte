<script lang="ts">
	// The learning app shell. Its CSS (tokens, base, reader) loads only for this group, so it can never
	// collide with the marketing global.css. Marketing pages are separate documents: links to them carry
	// data-sveltekit-reload.
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { loadReaderOnDemand } from '$lib/features/reader/lazy-reader';
	import { nowPlaying } from '$lib/state/now-playing.svelte';
	import { activeCall } from '$lib/state/active-call.svelte';
	import '$lib/styles/tokens.css';
	import '$lib/styles/base.css';
	import '$lib/styles/reader.css';

	let { children }: { children: Snippet } = $props();

	// Port of the router redirect. The code (and the session) loads only on the routes that need it, so a lesson
	// page keeps its small first load.
	const GUARDED = /^\/(login|web-login|welcome|onboarding|home|library|vocabulary|profile|profile-details|edit_profile|complete-profile|settings|premium|invite|progress|placement-test|playlist|quiz|leaderboard|journey|community|people|inbox|notifications|practice|speak|games|game-hub|admin|r)(\/|$)/;
	let guard = $state<typeof import('$lib/features/auth/guard') | null>(null);
	$effect(() => {
		if (!GUARDED.test(page.url.pathname)) return;
		if (!guard) void import('$lib/features/auth/guard').then((m) => (guard = m));
	});
	// Analytics code (journal, REST sender, session follow-up) stays out of the first load: it is fetched on the first
	// interaction, or when the page is hidden/closed (a visit that never interacts is recorded only if the load finishes).
	// Service worker (offline lessons and the update prompt): registered after load and idle, its code fetched only then.
	let update = $state<{ Prompt: typeof import('$lib/features/offline/UpdatePrompt.svelte').default; handle: import('$lib/features/offline/register').UpdateHandle } | null>(null);
	onMount(() => {
		// 10 s after load (immediately in the e2e build): the activity heartbeat and the worker (features/after-load); the worker's precache and this small module stay out of the first-load budget.
		const go = () =>
			setTimeout(
				() =>
					void import('$lib/features/after-load').then((m) =>
						m.afterLoad((handle) => void import('$lib/features/offline/UpdatePrompt.svelte').then((p) => (update = { Prompt: p.default, handle })))
					),
				import.meta.env.MODE === 'e2e' ? 0 : 10_000
			);
		if (document.readyState === 'complete') go();
		else addEventListener('load', go, { once: true });
	});

	// The online/offline banner: its code is fetched on the first 'offline' event, or at once when the page opens offline. A chunk cannot be
	// fetched once the connection is gone, so it is also warmed 10 s after load (immediately in the e2e build), after the first load is done.
	let Offline = $state<typeof import('$lib/features/offline/OfflineBanner.svelte').default | null>(null);
	onMount(() => {
		let chunk: Promise<typeof import('$lib/features/offline/OfflineBanner.svelte')> | undefined;
		const get = () => (chunk ??= import('$lib/features/offline/OfflineBanner.svelte'));
		// A failed fetch (the connection is gone and the chunk was never warmed) is forgotten and the listeners stay, so the next
		// offline or online event tries again; once the banner is loaded they are no longer needed.
		const load = () =>
			void get().then(
				(m) => {
					Offline = m.default;
					removeEventListener('offline', load);
					removeEventListener('online', load);
				},
				() => (chunk = undefined)
			);
		if (!navigator.onLine) load();
		addEventListener('offline', load);
		addEventListener('online', load);
		const warm = setTimeout(() => void get().catch(() => (chunk = undefined)), import.meta.env.MODE === 'e2e' ? 0 : 10_000);
		return () => {
			clearTimeout(warm);
			removeEventListener('offline', load);
			removeEventListener('online', load);
		};
	});

	onMount(() => {
		// merge-into-hosting puts <meta name="robots" content="noindex" id="shell-robots"> in the raw HTML of /_shell.html (the page every
		// rewritten URL is answered with). The real route has now been resolved and sets its own head, so the placeholder goes.
		document.getElementById('shell-robots')?.remove();
	});

	onMount(() => {
		// App screens boot language preferences here; the lesson page does it with its lazily loaded reader.
		if (!location.pathname.startsWith('/lesson/')) void import('$lib/state/boot').then((m) => m.bootPreferences());
		const stop = loadReaderOnDemand(() => void import('$lib/analytics/analytics.svelte').then((m) => m.startAnalytics()), null);
		const onHide = () => void import('$lib/analytics/analytics.svelte').then((m) => m.startAnalytics()?.flush());
		const visibility = () => document.visibilityState === 'hidden' && onHide();
		document.addEventListener('visibilitychange', visibility);
		addEventListener('pagehide', onHide);
		return () => {
			stop();
			document.removeEventListener('visibilitychange', visibility);
			removeEventListener('pagehide', onHide);
		};
	});

	// Reading mode: a lesson page has no site header and no Learn navigation, only a small way back, so the text has the
	// whole screen. The Learn navigation (sidebar on desktop, row on phones) is its own component, fetched on the first app
	// screen, never on a lesson.
	const reading = $derived(page.url.pathname.startsWith('/lesson/'));
	// The quick start ("Get started" on the landing page) is a short funnel: no Learn navigation to wander off into before the first lesson.
	const focused = $derived(page.url.pathname === '/start');
	let LearnNav = $state<typeof import('$lib/features/learn/LearnNav.svelte').default | null>(null);
	// The site header too: no lesson shows it, so it stays out of the lesson page's first load (a same-size bar holds its place).
	let Header = $state<typeof import('$lib/marketing/Header.svelte').default | null>(null);
	$effect(() => {
		if (reading) return;
		if (!LearnNav && !focused) void import('$lib/features/learn/LearnNav.svelte').then((m) => (LearnNav = m.default));
		if (!Header) void import('$lib/marketing/Header.svelte').then((m) => (Header = m.default));
	});
	// "Back" returns to the screen the lesson was opened from; a lesson opened directly goes to Home.
	let openedInApp = false;
	afterNavigate(({ from, to }) => {
		// A failed load gives a navigation target with no url, so both sides are read optionally.
		if (to?.url?.pathname.startsWith('/lesson/')) // The quick start replaces itself with the lesson: Back then goes to the Learn tab (/home), not to the landing page behind it.
			openedInApp = !!from?.url && !from.url.pathname.startsWith('/lesson/') && from.url.pathname !== '/start';
	});
	function back(e: MouseEvent) {
		if (!openedInApp || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
		e.preventDefault();
		history.back();
	}

	// The contextual profile suggestion: its code is fetched only on Library, Inbox and Speak (it waits 8 s there, then the policy decides).
	let ProfilePrompt = $state<typeof import('$lib/features/profile/ProfilePrompt.svelte').default | null>(null);
	$effect(() => {
		if (!ProfilePrompt && /^\/(library|inbox|speak)(\/|$)/.test(page.url.pathname)) void import('$lib/features/profile/ProfilePrompt.svelte').then((m) => (ProfilePrompt = m.default));
	});

	// The bar's code loads only once audio has been handed over to it.
	let NowPlayingBar = $state<typeof import('$lib/features/playback/NowPlayingBar.svelte').default | null>(null);
	$effect(() => {
		if (nowPlaying.active && !NowPlayingBar) void import('$lib/features/playback/NowPlayingBar.svelte').then((m) => (NowPlayingBar = m.default));
	});
	// The floating mini player of a call that is still connected: its code loads only once a session exists (never on a first load).
	let MiniRoom = $state<typeof import('$lib/features/rooms/MiniRoom.svelte').default | null>(null);
	$effect(() => {
		if (activeCall.session && !MiniRoom) void import('$lib/features/rooms/MiniRoom.svelte').then((m) => (MiniRoom = m.default));
	});
	$effect(() => {
		if (guard && GUARDED.test(page.url.pathname)) guard.runGuard(page.url.pathname, page.url.search);
	});
</script>

{#if update}<update.Prompt handle={update.handle} />{/if}
{#if Offline}<Offline />{/if}
<div class="shell" class:reading>
	{#if reading}
		<a class="exit" href="/home" onclick={back} aria-label="Back" data-testid="reader-exit">
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
			<span class="brand">Fluly<span class="dot" aria-hidden="true"></span></span>
		</a>
	{:else if Header}
		<Header inApp current="learn" />
	{:else}
		<div class="header-space" aria-hidden="true"></div>
	{/if}
	<div class="learn" class:has-nav={!reading && !focused}>
		{#if !reading && !focused}
			{#if LearnNav}<LearnNav />{:else}<div class="nav-space" aria-hidden="true"></div>{/if}
		{/if}
		<main id="main" tabindex="-1">
			{@render children()}
		</main>
	</div>
	{#if ProfilePrompt}<ProfilePrompt />{/if}
	{#if NowPlayingBar && nowPlaying.active}<NowPlayingBar />{/if}
	{#if MiniRoom && activeCall.session && page.url.pathname !== `/speak/room/${encodeURIComponent(activeCall.session.roomId)}`}<MiniRoom {reading} />{/if}
</div>

<style>
	/* Holds the site header's place (its colour and height) for the moment before it loads. */
	.header-space {
		block-size: var(--learn-header-h, 4.125rem);
		background: var(--c-bg);
	}
	/* Desktop: the Learn sidebar on the left (an icon rail below 1200px), the screen on the right. */
	@media (min-width: 769px) {
		.learn.has-nav {
			display: grid;
			grid-template-columns: 5.5rem minmax(0, 1fr);
			align-items: start;
		}
		.learn.has-nav > :global(nav),
		.nav-space {
			position: sticky;
			inset-block-start: var(--learn-header-h, 4.125rem);
		}
	}
	@media (min-width: 1200px) {
		.learn.has-nav {
			grid-template-columns: 15rem minmax(0, 1fr);
		}
	}
	/* Phones: the row's height, reserved until the component has loaded. */
	.nav-space {
		block-size: 3.5rem;
	}
	@media (min-width: 769px) {
		.nav-space {
			block-size: calc(100dvh - var(--learn-header-h, 4.125rem));
		}
	}
	main:focus {
		outline: none;
	}
	/* Reading mode: the only chrome is this link, at the top left of the page (it scrolls away with the title). */
	.exit {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		margin: var(--space-3) 0 0 var(--space-3);
		padding: 0.4rem 0.85rem 0.4rem 0.5rem;
		font-weight: 800;
		font-size: 1rem;
		color: var(--c-text);
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		box-shadow: var(--c-shadow);
		transition:
			background var(--duration-fast) var(--ease-out),
			transform var(--duration-fast) var(--ease-out);
	}
	.exit:hover {
		background: var(--c-surface-elevated);
		transform: translateX(-2px);
	}
	.exit:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.exit svg {
		inline-size: 1.15rem;
		block-size: 1.15rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	:global([dir='rtl']) .exit svg {
		transform: scaleX(-1);
	}
	.brand {
		position: relative;
		letter-spacing: -0.02em;
	}
	.dot {
		position: absolute;
		inset-block-start: 0.15rem;
		inset-inline-end: -0.35rem;
		inline-size: 0.32rem;
		block-size: 0.32rem;
		background: var(--c-gold-bright);
		border-radius: 50%;
	}
	/* The narrowest phones: the back pill is just its arrow, leaving the room to the reader's buttons. */
	@media (max-width: 359px) {
		.exit {
			padding-inline: 0.5rem;
		}
		.brand {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.exit,
		.exit:hover {
			transition: none;
			transform: none;
		}
	}
</style>
