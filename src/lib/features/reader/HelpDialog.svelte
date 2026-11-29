<script lang="ts">
	import { onMount } from 'svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';

	let { onclose }: { onclose: () => void } = $props();
	const t = i18n.t;
	let dialog: HTMLDialogElement;
	onMount(() => dialog.showModal());
</script>

<dialog bind:this={dialog} class="dlg" aria-labelledby="help-title" onclose={onclose}>
	<h2 id="help-title">{t('Keyboard shortcuts')}</h2>
	<dl>
		<dt><kbd>Space</kbd> / <kbd>K</kbd></dt><dd>{t('Play')} / {t('Pause')}</dd>
		<dt><kbd>J</kbd> / <kbd>L</kbd></dt><dd>{t('Previous sentence')} / {t('Next sentence')}</dd>
		<dt><kbd>&larr;</kbd> <kbd>&rarr;</kbd></dt><dd>Move by word (in the lesson text)</dd>
		<dt><kbd>&uarr;</kbd> <kbd>&darr;</kbd></dt><dd>Move by sentence</dd>
		<dt><kbd>Enter</kbd></dt><dd>Open the word card</dd>
		<dt><kbd>Esc</kbd></dt><dd>{t('Close')}</dd>
	</dl>
	<Button onclick={() => dialog.close()}>{t('Close')}</Button>
</dialog>

<style>
	.dlg {
		max-inline-size: 26rem;
		inline-size: calc(100% - 2rem);
		padding: var(--space-6);
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: var(--space-2) var(--space-4);
	}
	dd {
		margin: 0;
	}
</style>
