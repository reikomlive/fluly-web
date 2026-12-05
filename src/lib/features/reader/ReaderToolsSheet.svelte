<script lang="ts">
	// ReaderTools sheet (reader_screen_web.dart _openReaderTools): Practice (Cloze, AI practice, Speaking, Vocabulary) and
	// "More reading settings" (appearance in the lesson). Loaded the first time the tools button is pressed.
	import { i18n } from '$lib/state/i18n.svelte';
	import { AUTO_MARK_MODES, type AutoMarkMode } from '$lib/domain/auto-mark';
	import Modal from '$lib/ui/Modal.svelte';

	let { onclose, onspeaking, onappearance, oncloze, autoMark, onautomark, captions, oncaptions, reading = false, onreading }: { reading?: boolean; onreading?: (on: boolean) => void; captions: boolean; oncaptions?: (on: boolean) => void; onclose: () => void; onspeaking: () => void; onappearance: () => void; oncloze?: () => void; autoMark: AutoMarkMode; onautomark: (mode: AutoMarkMode) => void } = $props();
	const MODE_LABELS: Record<AutoMarkMode, string> = { off: 'Off', unknownOnly: 'New words only', learningAndNew: 'Learning and new words', all: 'All words' };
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
			{#if oncloze}<li><button type="button" onclick={() => choose(oncloze)} data-testid="tools-cloze">{t('Cloze')}</button></li>{/if}
			<li><button type="button" onclick={() => choose(onspeaking)} data-testid="tools-ai">{t('AI practice')}</button></li>
			<li><a href="/speak" data-testid="tools-speaking">{t('Speaking')}</a></li>
			<li><a href="/vocabulary" data-testid="tools-vocabulary">{t('Vocabulary')}</a></li>
		</ul>
	</details>
	<details class="group" open>
		<summary>{t('More reading settings')}</summary>
		<fieldset class="auto">
			<legend>{t('Auto-mark while reading')}</legend>
			<p>{t('Use the same vocabulary behavior as mobile')}</p>
			{#each AUTO_MARK_MODES as m (m)}
				<label><input type="radio" name="auto-mark" value={m} checked={autoMark === m} onchange={() => choose(() => onautomark(m))} data-testid={`auto-mark-${m}`} />{t(MODE_LABELS[m])}</label>
			{/each}
		</fieldset>
		{#if onreading}
			<label class="switch"><input type="checkbox" role="switch" checked={reading} onchange={(e) => onreading(e.currentTarget.checked)} data-testid="tools-reading-mode" />{t('Reading mode')}<small>{t('Hide the video and show the whole text; the audio keeps playing')}</small></label>
		{/if}
		{#if oncaptions}
			<label class="switch"><input type="checkbox" role="switch" checked={captions} onchange={(e) => oncaptions(e.currentTarget.checked)} data-testid="tools-captions" />{t('Captions')}<small>{t('Show the current sentence over the fullscreen video')}</small></label>
		{/if}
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
	.switch {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0 var(--space-2);
		align-items: center;
		padding: var(--space-2) var(--space-3);
		font-weight: 600;
	}
	.switch small {
		grid-column: 2;
		color: var(--c-muted);
		font-weight: 400;
	}
	.auto {
		margin: 0 0 var(--space-3);
		padding: 0 var(--space-3);
		border: 0;
	}
	.auto legend {
		padding: 0;
		font-weight: 600;
	}
	.auto p {
		margin: 0 0 var(--space-2);
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.auto label {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		min-block-size: 2.5rem;
		cursor: pointer;
	}
	.auto input:focus-visible {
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
