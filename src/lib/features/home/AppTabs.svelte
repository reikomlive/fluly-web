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
		padding: 0 0.4rem;
		font-size: 0.75rem;
		font-weight: 800;
		color: #fff;
		background: var(--c-accent, #6d28d9);
		border-radius: 999px;
	}
	.tabs {
		display: flex;
		gap: var(--space-2);
		overflow-x: auto;
		padding: var(--space-2) var(--space-4);
		border-block-end: 1px solid var(--c-border);
	}
	a {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
		color: var(--c-text);
		text-decoration: none;
		border-radius: var(--radius);
		white-space: nowrap;
	}
	a[aria-current='page'] {
		background: var(--c-accent);
		color: var(--c-accent-text);
		font-weight: 600;
	}
</style>
