<script lang="ts">
	// Non-modal <dialog> with a labelled heading. Side panel above 900 px, bottom sheet below.
	import { onMount, tick } from 'svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import type { ReaderController } from '../reader/reader.svelte';

	let { reader }: { reader: ReaderController } = $props();
	const t = i18n.t;
	let dialog: HTMLDialogElement;
	const card = $derived(reader.card);
	const current = $derived(card ? reader.existingStatus(card.cleanId) : 0);

	onMount(() => {
		dialog.show();
		void tick().then(() => dialog.querySelector<HTMLElement>('[data-close]')?.focus({ preventScroll: true }));
	});

	function close() {
		reader.closeCard();
		document.getElementById('lesson-text')?.focus({ preventScroll: true });
	}
</script>

{#if card}
	<dialog bind:this={dialog} class="card" aria-labelledby="card-title" data-testid="word-card" onclose={() => reader.closeCard()}>
		<div class="top">
			<h2 id="card-title" lang={reader.view.lang} dir={reader.view.dir}>{card.text}</h2>
			<Button variant="quiet" onclick={close} aria-label={t('Close')} data-close><Icon name="close" /></Button>
		</div>
		<p class="translation" aria-live="polite" data-testid="translation">
			{#if card.loading}{t('Translating...')}{:else if card.translation}{card.translation}{:else}{t('No translation found')}{/if}
		</p>
		{#if card.baseForm}
			<p class="root" data-testid="root-form">
				<span class="muted">{t('Root: ')}</span><b lang={reader.view.lang} dir={reader.view.dir}>{card.baseForm}</b>{#if card.root}<span class="muted"> ({card.root})</span>{/if}
			</p>
		{/if}
		{#if card.translation}
			<div class="status" role="group" aria-label={t('Save word')}>
				{#each [1, 2, 3, 4, 5] as level (level)}
					<Button
						variant={current === level ? 'primary' : 'default'}
						aria-pressed={current === level}
						aria-label={`${t('Save word')} ${level}`}
						onclick={() => reader.saveWord(level)}
						data-testid={`save-${level}`}>{level}</Button
					>
				{/each}
			</div>
			{#if session.status !== 'signed-in'}
				<p class="hint">{t('Sign in to keep your words on every device.')}</p>
			{/if}
		{/if}
		<p class="visually-hidden" role="status">{reader.savedMessage}</p>
	</dialog>
{/if}

<style>
	.card {
		position: fixed;
		inset-inline: var(--space-2);
		inset-block: auto 4.75rem;
		z-index: 30;
		margin: 0;
		padding: var(--space-4);
		inline-size: auto;
		color: var(--c-text);
		background: var(--c-surface-elevated);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow-hover);
		animation: cardIn var(--duration-base) var(--ease-out);
	}
	@keyframes cardIn {
		from {
			opacity: 0;
			transform: translateY(10px) scale(0.98);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}
	@media (min-width: 901px) {
		.card {
			inset-inline: auto var(--space-4);
			inset-block: 6rem auto;
			inline-size: 22rem;
		}
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2);
	}
	h2 {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.translation {
		font-size: 1.125rem;
		min-block-size: 1.5rem;
		white-space: pre-line;
	}
	.root {
		font-size: 0.875rem;
	}
	.muted {
		color: var(--c-muted, inherit);
		opacity: 0.75;
	}
	.status {
		display: flex;
		gap: var(--space-2);
	}
	.hint {
		color: var(--c-muted);
		font-size: 0.875rem;
	}
</style>
