<script lang="ts">
	// The Learn navigation, laid out like YouTube's guide: a sidebar with icons and labels on wide screens, an icon rail
	// on medium screens, a sideways-scrolling row on phones. The app layout fetches this component after the page has
	// loaded, so none of it is in any page's first load.
	import { page } from '$app/state';
	import { isAdmin } from '$lib/domain/admin';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';

	const t = i18n.t;
	// [id, label, href, icon path (24 x 24, stroked)]
	const TABS = [
		['home', 'Home', '/home', 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z'],
		['library', 'Library', '/library', 'M4 19.5v-15A1.5 1.5 0 0 1 5.5 3H20v18H5.5A1.5 1.5 0 0 1 4 19.5zm0 0A1.5 1.5 0 0 1 5.5 18H20'],
		['review', 'Review', '/vocabulary', 'M21 12a9 9 0 1 1-2.64-6.36L21 8M21 3v5h-5'],
		['journey', 'Journey', '/journey', 'M5 21V4m0 0h11l-2 4 2 4H5'],
		['speak', 'Speak', '/speak', 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zm7 8a7 7 0 0 1-14 0m7 7v3'],
		['practice', 'Practice', '/practice', 'M4 20h4L19 9l-4-4L4 16zm10-14 4 4'],
		['inbox', 'Inbox', '/inbox', 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z'],
		['community', 'Community', '/community/feed', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75'],
		['people', 'People', '/people', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18']
	] as const;
	// Flutter adds the Admin destination only when AppConstants.isAdmin(email); the /admin page checks again and the rules decide what the data allows.
	const admin = $derived(session.status === 'signed-in' && isAdmin(session.user?.email));
	const path = $derived(page.url.pathname);
	const current = $derived(TABS.find(([, , href]) => path === href || path.startsWith(href.replace(/\/feed$/, '') + '/'))?.[0] ?? (path === '/community' ? 'community' : path.startsWith('/admin') ? 'admin' : ''));

	// The Inbox badge needs the session and a chat listener: loaded on app screens only, never on a lesson page.
	let inbox = $state<typeof import('$lib/features/inbox/unread.svelte') | null>(null);
	$effect(() => {
		if (!path.startsWith('/lesson/') && !inbox) void import('$lib/features/inbox/unread.svelte').then((m) => (inbox = m));
	});
	$effect(() => inbox?.unread.sync());
	// On a phone the row scrolls sideways: keep the current tab in view.
	$effect(() => {
		if (current) document.querySelector(`[data-testid="tab-${current}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	});
</script>

<nav class="learn-nav" aria-label={t('Main')}>
	{#each TABS as [id, label, href, d] (id)}
		<a {href} aria-current={id === current ? 'page' : undefined} data-testid="tab-{id}">
			<svg viewBox="0 0 24 24" aria-hidden="true"><path {d} /></svg>
			<span class="label">{t(label)}</span>
			{#if id === 'inbox' && inbox && inbox.unread.count > 0}<span class="badge" data-testid="tab-inbox-badge">{inbox.unread.count}</span>{:else if id === 'inbox' && inbox && inbox.unread.notifications > 0}<span class="dot" data-testid="tab-inbox-dot"><span class="sr">{t('Unread')}</span></span>{/if}
		</a>
	{/each}
	{#if admin}
		<a href="/admin" aria-current={current === 'admin' ? 'page' : undefined} data-testid="tab-admin">
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6zm0 6a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm-3.5 7a3.5 3.5 0 0 1 7 0" /></svg>
			<span class="label">{t('Admin')}</span>
		</a>
	{/if}
	<!-- Back to the landing page: a separate document, so a full load. -->
	<a href="/" class="site-link" data-sveltekit-reload data-testid="tab-site">
		<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg>
		<span class="label">{t('Fluly home')}</span>
	</a>
</nav>

<style>
	/* Phones: one sideways-scrolling row under the site header, as before. */
	.learn-nav {
		position: sticky;
		inset-block-start: 0;
		z-index: 40;
		display: flex;
		gap: var(--space-1);
		overflow-x: auto;
		scrollbar-width: none;
		padding: var(--space-2) var(--space-3);
		background: color-mix(in srgb, var(--c-bg) 90%, transparent);
		backdrop-filter: blur(14px);
		border-block-end: 1px solid var(--c-border);
	}
	.learn-nav::-webkit-scrollbar {
		display: none;
	}
	a {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		min-block-size: 2.5rem;
		padding-inline: var(--space-3);
		color: var(--c-muted);
		font-weight: 600;
		font-size: 0.9375rem;
		text-decoration: none;
		white-space: nowrap;
		border-radius: 999px;
		transition: color var(--duration-fast) var(--ease-out), background var(--duration-fast) var(--ease-out);
	}
	a:hover {
		color: var(--c-text);
		background: var(--c-accent-soft);
	}
	a[aria-current='page'] {
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		font-weight: 700;
	}
	svg {
		display: none;
		inline-size: 1.375rem;
		block-size: 1.375rem;
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.badge {
		padding: 0.05rem 0.45rem;
		font-size: 0.75rem;
		font-weight: 800;
		line-height: 1.4;
		color: #1e1b4b;
		background: var(--c-gold-bright, #fcd34d);
		border-radius: 999px;
	}

	.dot {
		position: absolute;
		inset-block-start: 0.3rem;
		inset-inline-end: 0.35rem;
		inline-size: 0.6rem;
		block-size: 0.6rem;
		background: var(--c-gold-bright, #fcd34d);
		border: 1.5px solid var(--c-bg);
		border-radius: 50%;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}

	/* Medium screens: an icon rail on the left, small label under each icon (YouTube's mini guide). */
	@media (min-width: 769px) {
		.learn-nav {
			z-index: 10; /* under the reader's control bar (20) and the now-playing bar (25), which span the full width */
			flex-direction: column;
			gap: var(--space-1);
			block-size: calc(100dvh - var(--learn-header-h, 4.125rem));
			overflow: hidden auto;
			padding: var(--space-3) var(--space-1);
			background: var(--c-bg);
			backdrop-filter: none;
			border-block-end: 0;
			border-inline-end: 1px solid var(--c-border);
		}
		a {
			flex-direction: column;
			justify-content: center;
			gap: 0.3rem;
			min-block-size: 4.25rem;
			padding: var(--space-2) var(--space-1);
			font-size: 0.6875rem;
			font-weight: 600;
			border-radius: var(--radius);
			white-space: normal;
			text-align: center;
		}
		a[aria-current='page'] {
			color: var(--c-text);
			font-weight: 800;
			background: var(--c-accent-soft);
		}
		a[aria-current='page'] svg {
			color: var(--c-accent);
		}
		svg {
			display: block;
		}
		/* Pinned to the bottom of the sidebar, under a divider. */
		.site-link {
			margin-block-start: auto;
			border-block-start: 1px solid var(--c-border);
			border-radius: 0 0 var(--radius) var(--radius);
		}
		.badge {
			position: absolute;
			inset-block-start: 0.35rem;
			inset-inline-end: calc(50% - 1.35rem);
			font-size: 0.6875rem;
		}
		.dot {
			inset-block-start: 0.7rem;
			inset-inline-end: calc(50% - 1.2rem);
		}
	}

	/* Wide screens: the full sidebar, icon and label side by side. */
	@media (min-width: 1200px) {
		.learn-nav {
			padding: var(--space-3);
		}
		a {
			flex-direction: row;
			justify-content: flex-start;
			gap: var(--space-4);
			min-block-size: 2.75rem;
			padding-inline: var(--space-3);
			font-size: 0.9375rem;
			text-align: start;
		}
		.badge {
			position: static;
			margin-inline-start: auto;
		}
		.dot {
			inset-block-start: 50%;
			inset-inline-end: var(--space-3);
			transform: translateY(-50%);
		}
	}
</style>
