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
	const GUARDED = /^\/(login|web-login|welcome|onboarding|home|library|vocabulary|profile|profile-details|edit_profile|complete-profile|settings|premium|invite|progress|placement-test|playlist|quiz|leaderboard|journey|community|people|inbox|practice|speak|games|game-hub|admin|r)(\/|$)/;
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

	// The Learn tab row. Labels are translated once the i18n module has loaded (after mount, so it stays out of the lesson
	// page's first load); the Inbox unread badge (session + chat listener) loads only on app screens, never on lesson pages.
	const TABS = [
		['home', 'Home', '/home'],
		['library', 'Library', '/library'],
		['review', 'Review', '/vocabulary'],
		['speak', 'Speak', '/speak'],
		['practice', 'Practice', '/practice'],
		['inbox', 'Inbox', '/inbox'],
		['community', 'Community', '/community/feed'],
		['people', 'People', '/people']
	] as const;
	const currentTab = $derived(TABS.find(([, , href]) => page.url.pathname === href || page.url.pathname.startsWith(href.replace(/\/feed$/, '') + '/'))?.[0] ?? (page.url.pathname === '/community' ? 'community' : ''));
	let tr = $state<((key: string) => string) | null>(null);
	let inbox = $state<typeof import('$lib/features/inbox/unread.svelte') | null>(null);
	onMount(() => void import('$lib/state/i18n.svelte').then((m) => (tr = m.i18n.t)));
	$effect(() => {
		if (!page.url.pathname.startsWith('/lesson/') && !inbox) void import('$lib/features/inbox/unread.svelte').then((m) => (inbox = m));
	});
	$effect(() => inbox?.unread.sync());
	// On a phone the row scrolls sideways: keep the current tab in view.
	$effect(() => {
		if (currentTab) document.querySelector(`[data-testid="tab-${currentTab}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
	<header class="top">
		<!-- The one Learn tab row (it replaced the separate per-screen tabs). Client-side links, so audio keeps playing. -->
		<nav class="links" aria-label={tr ? tr('Main') : 'Main'}>
			{#each TABS as [id, label, href] (id)}
				<a {href} aria-current={id === currentTab ? 'page' : undefined} data-testid="tab-{id}"
					>{tr ? tr(label) : label}{#if id === 'inbox' && inbox && inbox.unread.count > 0}<span class="badge" data-testid="tab-inbox-badge">{inbox.unread.count}</span>{/if}</a
				>
			{/each}
		</nav>
	</header>
	<main id="main" tabindex="-1">
		{@render children()}
	</main>
	{#if NowPlayingBar && nowPlaying.active}<NowPlayingBar />{/if}
</div>

<style>
	.top {
		position: sticky;
		inset-block-start: 0;
		z-index: 40;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		min-block-size: var(--bar-height);
		padding-inline: var(--space-4);
		background: color-mix(in srgb, var(--c-bg) 86%, transparent);
		backdrop-filter: blur(14px);
		border-block-end: 1px solid var(--c-border);
	}
	.links {
		display: flex;
		justify-content: safe center;
		gap: var(--space-2);
		max-inline-size: 100%;
		overflow-x: auto;
		scrollbar-width: none;
		padding-block: var(--space-2);
	}
	.links::-webkit-scrollbar {
		display: none;
	}
	.links a {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.625rem;
		padding-inline: var(--space-4);
		color: var(--c-muted);
		font-weight: 600;
		font-size: 0.9375rem;
		text-decoration: none;
		white-space: nowrap;
		border-radius: 999px;
		transition: color var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out);
	}
	.links a:hover {
		color: var(--c-text);
		background: var(--c-accent-soft);
	}
	.links a[aria-current='page'] {
		background: var(--c-accent-grad, var(--c-accent));
		color: var(--c-accent-text);
		font-weight: 700;
		box-shadow: var(--c-glow);
	}
	.badge {
		margin-inline-start: var(--space-1);
		padding: 0.1rem 0.45rem;
		font-size: 0.75rem;
		font-weight: 800;
		color: #1e1b4b;
		background: var(--c-gold-bright, #fcd34d);
		border-radius: 999px;
	}
	main:focus {
		outline: none;
	}
</style>
