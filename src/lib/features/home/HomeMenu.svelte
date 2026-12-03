<script lang="ts">
	// The home's menu (showMenuBottomSheet): Leaderboard, Premium (gold), My Profile and App Settings, plus Progress and Journey.
	// A popover under the button on wide screens, a bottom sheet on phones. The button is gold for Premium people.
	// Phones: the site header's own menu button is hidden on Home (two ☰ side by side), so this menu also carries the website links.
	import { tick } from 'svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { premium = false }: { premium?: boolean } = $props();
	const t = i18n.t;
	// [id, label, href, icon path, gold]
	const ITEMS = [
		['leaderboard', 'Leaderboard', '/leaderboard', 'M8 21h8m-4-4v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3m10-4h3v1a3 3 0 0 1-3 3', false],
		['premium', 'Premium Access', '/premium', 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z', true],
		['profile', 'My Profile', '/profile', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0', false],
		['settings', 'App Settings', '/settings', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.4l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2.4-1.4L14.2 3h-4l-.4 2.8a7 7 0 0 0-2.4 1.4l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.8l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2.4 1.4l.4 2.8h4l.4-2.8a7 7 0 0 0 2.4-1.4l2.4 1 2-3.4-2-1.6c.1-.5.1-.9.1-1.4z', false],
		['progress', 'Progress', '/progress', 'M3 17l6-6 4 4 8-8M15 7h6v6', false],
		['journey', 'Journey', '/journey', 'M5 21V4m0 0 5 2 5-2 4 2v8l-4-2-5 2-5-2', false]
	] as const;
	// The site header's links (Header.svelte; English there too in the app). Full page loads: the marketing pages carry no app code.
	const SITE = [
		['features', 'Features', '/features'],
		['blog', 'Blog', '/blog'],
		['languages', 'Languages', '/language'],
		['groups', 'Groups', '/community'],
		['pricing', 'Pricing', '/pricing'],
		['about', 'About', '/about']
	] as const;

	let open = $state(false);
	let sheet = $state(false);
	let root: HTMLElement;
	let button: HTMLButtonElement;

	async function toggle() {
		if (open) return close();
		sheet = matchMedia('(max-width: 40rem)').matches;
		open = true;
		if (!sheet) {
			await tick();
			root.querySelector<HTMLElement>('a')?.focus();
		}
	}
	function close(refocus = true) {
		open = false;
		if (refocus) button?.focus();
	}
	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && open && !sheet) {
			e.stopPropagation();
			close();
		}
	}
	function onfocusout(e: FocusEvent) {
		const next = e.relatedTarget as Node | null;
		if (open && !sheet && next && !root.contains(next)) open = false;
	}
</script>

<svelte:window onpointerdown={(e) => open && !sheet && !root.contains(e.target as Node) && (open = false)} />

<div class="menu" bind:this={root} {onkeydown} {onfocusout} role="presentation">
	<button type="button" class="trigger" class:gold={premium} bind:this={button} onclick={toggle} aria-expanded={open} aria-haspopup="true" aria-label={t('Menu')} data-testid="home-menu">
		<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
	</button>
	{#if open && !sheet}
		<div class="pop" aria-label={t('Menu')} role="group" data-testid="home-menu-pop">
			{@render list()}
		</div>
	{/if}
</div>
{#if open && sheet}
	<Modal title={t('Menu')} onclose={() => close()} testid="home-menu-sheet" sheet>
		{@render list()}
	</Modal>
{/if}

{#snippet list()}
	<ul>
		{#each ITEMS as [id, label, href, d, gold] (id)}
			<li>
				<a {href} class:gold onclick={() => close(false)} data-testid={`menu-${id}`}>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path {d} /></svg>
					<span>{t(label)}</span>
				</a>
			</li>
		{/each}
	</ul>
	<ul class="site" aria-label="Fluly" data-testid="menu-site">
		{#each SITE as [id, label, href] (id)}
			<li><a {href} data-sveltekit-reload onclick={() => close(false)} data-testid={`menu-site-${id}`}><span>{label}</span></a></li>
		{/each}
	</ul>
{/snippet}

<style>
	/* Website links: only where the site header has no menu of its own here (phones). */
	.site {
		display: none;
	}
	@media (max-width: 768px) {
		.site {
			display: grid;
			margin-block-start: var(--space-2);
			padding-block-start: var(--space-2);
			border-block-start: 1px solid var(--c-border);
		}
		.site a {
			font-weight: 500;
			color: var(--c-muted);
		}
	}
	.menu {
		position: relative;
	}
	.trigger {
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-muted);
		background: var(--c-surface);
		border: 1.5px solid var(--c-border);
		border-radius: 999px;
		cursor: pointer;
		transition:
			border-color var(--duration-fast) var(--ease-out),
			background var(--duration-fast) var(--ease-out),
			color var(--duration-fast) var(--ease-out);
	}
	.trigger:hover,
	.trigger[aria-expanded='true'] {
		color: var(--c-accent);
		border-color: var(--c-border-strong);
		background: var(--c-accent-soft);
	}
	.trigger.gold {
		color: var(--c-gold);
		background: var(--c-gold-soft);
		border-color: var(--c-gold);
	}
	.trigger:focus-visible,
	a:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	svg {
		inline-size: 1.25rem;
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.pop {
		position: absolute;
		inset-inline-end: 0;
		inset-block-start: calc(100% + var(--space-2));
		z-index: 60;
		min-inline-size: 15rem;
		padding: var(--space-2);
		background: var(--c-surface-elevated);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow-hover);
		animation: pop var(--duration-fast) var(--ease-out);
	}
	ul {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	a {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		color: var(--c-text);
		font-weight: 600;
		text-decoration: none;
		border-radius: var(--radius);
		transition: background var(--duration-fast) var(--ease-out);
	}
	a:hover {
		background: var(--c-accent-soft);
	}
	a svg {
		color: var(--c-accent);
	}
	a.gold,
	a.gold svg {
		color: var(--c-gold);
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: translateY(-4px) scale(0.98);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pop {
			animation: none;
		}
		.trigger,
		a {
			transition: none;
		}
	}
</style>
