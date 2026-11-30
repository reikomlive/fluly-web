<script lang="ts">
	// The learning app shell. Its CSS (tokens, base, reader) loads only for this group, so it can never
	// collide with the marketing global.css. Marketing pages are separate documents: links to them carry
	// data-sveltekit-reload.
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { loadReaderOnDemand } from '$lib/features/reader/lazy-reader';
	import { nowPlaying } from '$lib/state/now-playing.svelte';
	import Header from '$lib/marketing/Header.svelte';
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
		// 10 s after load (immediately in the e2e build): the worker's precache and this small module stay out of the first-load budget.
		const go = () =>
			setTimeout(
				() =>
					void import('$lib/features/offline/register').then((m) =>
						m.registerServiceWorker((handle) => void import('$lib/features/offline/UpdatePrompt.svelte').then((p) => (update = { Prompt: p.default, handle })))
					),
				import.meta.env.MODE === 'e2e' ? 0 : 10_000
			);
		if (document.readyState === 'complete') go();
		else addEventListener('load', go, { once: true });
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

	// The Learn navigation (sidebar on desktop, row on phones) is its own component, never in a page's first load. App
	// screens fetch it right after mount; a lesson page waits for the reader's first move (pointer, wheel, scroll, key,
	// touch), so the lesson keeps its JS budget. Its space is reserved from the first paint, so nothing shifts when it
	// arrives. Leaving a lesson through it keeps the audio playing.
	const showNav = true;
	let LearnNav = $state<typeof import('$lib/features/learn/LearnNav.svelte').default | null>(null);
	onMount(() => {
		const load = () => void import('$lib/features/learn/LearnNav.svelte').then((m) => (LearnNav = m.default));
		if (!location.pathname.startsWith('/lesson/')) return load();
		const events = ['pointermove', 'pointerdown', 'wheel', 'scroll', 'keydown', 'touchstart', 'focusin'] as const;
		const fire = () => {
			stop();
			load();
		};
		const stop = () => events.forEach((e) => removeEventListener(e, fire, true));
		events.forEach((e) => addEventListener(e, fire, { capture: true, passive: true }));
		return stop;
	});

	// The bar's code loads only once audio has been handed over to it.
	let NowPlayingBar = $state<typeof import('$lib/features/playback/NowPlayingBar.svelte').default | null>(null);
	$effect(() => {
		if (nowPlaying.active && !NowPlayingBar) void import('$lib/features/playback/NowPlayingBar.svelte').then((m) => (NowPlayingBar = m.default));
	});
	$effect(() => {
		if (guard && GUARDED.test(page.url.pathname)) guard.runGuard(page.url.pathname, page.url.search);
	});
</script>

{#if update}<update.Prompt handle={update.handle} />{/if}
<div class="shell">
	<Header inApp current="learn" />
	<div class="learn" class:has-nav={showNav}>
		{#if showNav && LearnNav}<LearnNav />{:else if showNav}<div class="nav-space" aria-hidden="true"></div>{/if}
		<main id="main" tabindex="-1">
			{@render children()}
		</main>
	</div>
	{#if NowPlayingBar && nowPlaying.active}<NowPlayingBar />{/if}
</div>

<style>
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
</style>
