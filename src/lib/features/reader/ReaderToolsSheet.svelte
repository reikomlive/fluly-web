<script lang="ts">
	// ReaderTools sheet (reader_screen_web.dart _openReaderTools): Practice (Cloze, AI practice, Speaking, Vocabulary) and
	// "More reading settings" (appearance in the lesson). Loaded the first time the tools button is pressed.
	import { i18n } from '$lib/state/i18n.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { onclose, onspeaking, onappearance }: { onclose: () => void; onspeaking: () => void; onappearance: () => void } = $props();
	const t = i18n.t;
	let modal: Modal;
	/** Closes the sheet first (focus goes back to the tools button), then runs what was chosen. */
	function choose(action: () => void): void {
		modal.close();
		action();
	}
</script>

<Modal bind:this={modal} title={t('Reader tools')} {onclose} testid="reader-tools" sheet dismissible>
	<details class="group" open>
		<summary>{t('Practice')}</summary>
		<ul>
			<li><button type="button" onclick={() => choose(onspeaking)} data-testid="tools-ai">{t('AI practice')}</button></li>
			<li><a href="/speak" data-testid="tools-speaking">{t('Speaking')}</a></li>
			<li><a href="/vocabulary" data-testid="tools-vocabulary">{t('Vocabulary')}</a></li>
		</ul>
	</details>
	<details class="group" open>
		<summary>{t('More reading settings')}</summary>
		<ul>
			<li><button type="button" onclick={() => choose(onappearance)} data-testid="tools-appearance">{t('Reader appearance')}</button></li>
		</ul>
	</details>
</Modal>

<style>
	.group {
		margin-block-end: var(--space-2);
		border-block-end: 1px solid var(--c-border);
	}
	summary {
		padding-block: var(--space-2);
		font-weight: 700;
		cursor: pointer;
	}
	summary:focus-visible,
	li :global(button:focus-visible),
	li :global(a:focus-visible) {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	ul {
		display: grid;
		gap: var(--space-1);
		margin: 0 0 var(--space-3);
		padding: 0;
		list-style: none;
	}
	li > :global(button),
	li > :global(a) {
		display: block;
		inline-size: 100%;
		padding: var(--space-2) var(--space-3);
		color: var(--c-text);
		font: inherit;
		text-align: start;
		text-decoration: none;
		background: none;
		border: 0;
		border-radius: var(--radius-md, 0.75rem);
		cursor: pointer;
	}
	li > :global(button:hover),
	li > :global(a:hover) {
		background: var(--c-accent-soft);
	}
</style>
