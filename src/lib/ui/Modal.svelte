<script lang="ts">
	// A native modal dialog: focus moves in, Escape or a tap outside closes it (unless `blocking`), focus returns to the opener.
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import Icon from './Icon.svelte';

	let {
		title,
		onclose,
		blocking = false,
		children,
		testid,
		sheet = false,
		dismissible = false,
		wide = false
	}: { title: string; onclose?: () => void; blocking?: boolean; children: Snippet; testid?: string; sheet?: boolean; dismissible?: boolean; wide?: boolean } = $props();
	let dialog: HTMLDialogElement;
	/** Closes the dialog the way Escape does: the browser gives focus back to what opened it, then `onclose` runs. */
	export function close(): void {
		dialog.close();
	}
	onMount(() => dialog.showModal());

	// A tap on the backdrop: the dialog itself is the target, and the point is outside its box (its padding is inside). Both
	// the press and the release must be outside, so selecting text inside and releasing outside does not close it.
	let downOutside = false;
	const outside = (e: PointerEvent) => {
		if (e.target !== dialog) return false;
		const r = dialog.getBoundingClientRect();
		return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
	};
	const pointerdown = (e: PointerEvent) => (downOutside = !blocking && outside(e));
	const pointerup = (e: PointerEvent) => {
		if (downOutside && outside(e)) dialog.close();
		downOutside = false;
	};
</script>

<dialog bind:this={dialog} class="modal" class:sheet class:wide aria-labelledby="modal-title" oncancel={(e) => blocking && e.preventDefault()} onclose={() => onclose?.()} onpointerdown={pointerdown} onpointerup={pointerup} data-testid={testid}>
	{#if dismissible}
		<div class="top">
			<h2 id="modal-title">{title}</h2>
			<button type="button" class="x" aria-label={i18n.t('Close')} onclick={() => dialog.close()} data-testid={testid ? `${testid}-x` : undefined}><Icon name="close" size={20} /></button>
		</div>
	{:else}
		<h2 id="modal-title">{title}</h2>
	{/if}
	{@render children()}
</dialog>

<style>
	.modal {
		max-inline-size: min(30rem, calc(100vw - 2rem));
		padding: var(--space-6);
		color: var(--c-text);
		background: var(--c-surface-elevated);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow-hover);
		animation: modalIn var(--duration-base) var(--ease-out);
	}
	.modal::backdrop {
		background: rgb(10 8 30 / 0.65);
		backdrop-filter: blur(6px);
	}
	h2 {
		margin: 0 0 var(--space-3);
	}
	.modal.wide {
		inline-size: min(34rem, calc(100vw - 2rem));
		max-inline-size: min(34rem, calc(100vw - 2rem));
	}
	.top {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		justify-content: space-between;
		margin-block-end: var(--space-4);
	}
	.top h2 {
		margin: 0;
		font-size: 1.25rem;
	}
	.x {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		padding: 0;
		color: var(--c-muted);
		background: var(--c-surface-subtle);
		border: 0;
		border-radius: 50%;
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
	}
	.x:hover {
		color: var(--c-text);
		background: var(--c-accent-soft);
	}
	.x:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	/* A bottom sheet on phones (the home's menu and pickers); a centred dialog elsewhere. */
	@media (max-width: 40rem) {
		.modal.sheet {
			inline-size: 100%;
			max-inline-size: 100%;
			max-block-size: 88dvh;
			margin: auto 0 0;
			border-end-start-radius: 0;
			border-end-end-radius: 0;
			animation-name: sheetIn;
		}
	}
	@keyframes sheetIn {
		from {
			opacity: 0;
			transform: translateY(24px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.modal {
			animation: none;
		}
	}
	@keyframes modalIn {
		from {
			opacity: 0;
			transform: translateY(8px) scale(0.98);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}
</style>
