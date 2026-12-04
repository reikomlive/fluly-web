<script lang="ts">
	// Flutter's NetworkService status banner (services/network_service.dart): a floating red "No internet connection" for 5 seconds when the
	// connection drops, a green "Back online" for 2 seconds when it returns after having been lost. The app layout fetches this component on
	// the first 'offline' event (or when the page opens offline), so it is in no first load; the event that fetched it is already gone,
	// so the state is read from navigator.onLine on mount.
	import { onMount } from 'svelte';
	import { i18n } from '$lib/state/i18n.svelte';

	const t = i18n.t;
	let shown = $state<'offline' | 'online' | null>(null);
	let wasOffline = false;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function show(kind: 'offline' | 'online') {
		clearTimeout(timer);
		shown = kind;
		timer = setTimeout(() => (shown = null), kind === 'online' ? 2000 : 5000);
	}
	function gone() {
		wasOffline = true;
		show('offline');
	}
	function back() {
		if (!wasOffline) return;
		wasOffline = false;
		show('online');
	}

	onMount(() => {
		if (!navigator.onLine) gone();
		addEventListener('offline', gone);
		addEventListener('online', back);
		return () => {
			clearTimeout(timer);
			removeEventListener('offline', gone);
			removeEventListener('online', back);
		};
	});
</script>

<div class="slot">
	{#if shown === 'offline'}
		<div class="banner off" role="alert" data-testid="net-offline"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 8.8a15 15 0 0 1 4-2.4m4-1A15 15 0 0 1 22 8.8M5 12.9a10 10 0 0 1 3.2-2m4-.9a10 10 0 0 1 6.8 2.9M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M3 3l18 18" /></svg>{t('No internet connection')}</div>
	{:else if shown === 'online'}
		<div class="banner on" role="status" data-testid="net-online"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 8.8a15 15 0 0 1 20 0M5 12.9a10 10 0 0 1 14 0M8.5 16.4a5 5 0 0 1 7 0M12 20h.01" /></svg>{t('Back online')}</div>
	{/if}
</div>

<style>
	.slot {
		position: fixed;
		inset-inline: var(--space-3);
		inset-block-end: calc(var(--space-4) + env(safe-area-inset-bottom, 0px));
		z-index: 60;
		display: flex;
		justify-content: center;
		pointer-events: none;
	}
	.banner {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: var(--space-3) var(--space-4);
		font-weight: 600;
		color: #fff;
		border-radius: var(--radius);
		box-shadow: 0 6px 24px rgb(0 0 0 / 0.25);
	}
	/* White text needs 4.5:1: darker than Flutter's redAccent and green. */
	.off {
		background: #b3261e;
	}
	.on {
		background: #2e7d32;
	}
	svg {
		inline-size: 1.4rem;
		block-size: 1.4rem;
		flex: none;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
