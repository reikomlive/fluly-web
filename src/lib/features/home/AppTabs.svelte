<script lang="ts">
	import { i18n } from '$lib/state/i18n.svelte';

	import { unread } from '../inbox/unread.svelte';

	let { current }: { current: 'home' | 'library' | 'review' | 'inbox' | 'practice' | 'speak' } = $props();
	const t = i18n.t;
	const tabs = [
		{ id: 'home', label: 'Home', href: '/home', external: false },
		{ id: 'library', label: 'Library', href: '/library', external: false },
		{ id: 'review', label: 'Review', href: '/vocabulary', external: false },
		{ id: 'speak', label: 'Speak', href: '/speak', external: false },
		{ id: 'practice', label: 'Practice', href: '/practice', external: false },
		{ id: 'inbox', label: 'Inbox', href: '/inbox', external: false }
	];
	$effect(() => unread.sync());
</script>

<nav class="tabs" aria-label={t('Main')}>
	{#each tabs as tab (tab.id)}
		<a href={tab.href} aria-current={tab.id === current ? 'page' : undefined} data-sveltekit-reload={tab.external ? '' : undefined} data-testid={`tab-${tab.id}`}>{t(tab.label)}{#if tab.id === 'inbox' && unread.count > 0}<span class="badge" data-testid="tab-inbox-badge" aria-label={t('Unread')}>{unread.count}</span>{/if}</a>
	{/each}
</nav>

<style>
	.badge {
		margin-inline-start: var(--space-1);
		padding: 0.1rem 0.45rem;
		font-size: 0.75rem;
		font-weight: 800;
		color: #1e1b4b;
		background: var(--c-gold-bright, #fcd34d);
		border-radius: 999px;
	}
	.tabs {
		display: flex;
		gap: var(--space-2);
		overflow-x: auto;
		padding: var(--space-2) var(--space-4);
		background: var(--c-surface-subtle);
		border-block-end: 1px solid var(--c-border);
		scrollbar-width: none;
	}
	.tabs::-webkit-scrollbar {
		display: none;
	}
	a {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.625rem;
		padding-inline: var(--space-4);
		color: var(--c-muted);
		font-weight: 600;
		font-size: 0.9375rem;
		text-decoration: none;
		border-radius: 999px;
		white-space: nowrap;
		transition:
			color var(--duration-fast) var(--ease-out),
			background var(--duration-fast) var(--ease-out),
			transform var(--duration-fast) var(--ease-out);
	}
	a:hover {
		color: var(--c-text);
		background: var(--c-accent-soft);
	}
	a[aria-current='page'] {
		background: var(--c-accent-grad, var(--c-accent));
		color: var(--c-accent-text);
		font-weight: 700;
		box-shadow: var(--c-glow);
	}
</style>
