<script lang="ts">
	// The Library app bar's "Download manager" button. The sheet (and the download service behind it) loads when it is first opened.
	import type { Component } from 'svelte';
	import { i18n } from '$lib/state/i18n.svelte';

	const t = i18n.t;
	let Sheet = $state<Component<{ onclose: () => void }> | null>(null);
	let open = $state(false);
	let button: HTMLButtonElement;
	async function show() {
		Sheet ??= (await import('./ManagerSheet.svelte')).default;
		open = true;
	}
	function close() {
		open = false;
		queueMicrotask(() => button?.focus());
	}
</script>

<button bind:this={button} type="button" class="mgr" aria-haspopup="dialog" aria-label={t('Download manager')} title={t('Download manager')} onclick={show} data-testid="download-manager-button">
	<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v7m0 0-3-3m3 3 3-3" /></svg>
</button>
{#if open && Sheet}<Sheet onclose={close} />{/if}

<style>
	.mgr {
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		padding: 0;
		color: var(--c-accent);
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.mgr:hover {
		background: var(--c-accent-soft);
	}
	.mgr:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
</style>
