<script lang="ts">
	// A native modal dialog: focus moves in, Escape closes it (unless `blocking`), focus returns to the opener.
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';

	let { title, onclose, blocking = false, children, testid }: { title: string; onclose?: () => void; blocking?: boolean; children: Snippet; testid?: string } = $props();
	let dialog: HTMLDialogElement;
	onMount(() => dialog.showModal());
</script>

<dialog bind:this={dialog} class="modal" aria-labelledby="modal-title" oncancel={(e) => blocking && e.preventDefault()} onclose={() => onclose?.()} data-testid={testid}>
	<h2 id="modal-title">{title}</h2>
	{@render children()}
</dialog>

<style>
	.modal {
		max-inline-size: min(28rem, calc(100vw - 2rem));
		padding: var(--space-4);
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.modal::backdrop {
		background: rgb(0 0 0 / 0.5);
	}
	h2 {
		margin: 0 0 var(--space-3);
	}
</style>
