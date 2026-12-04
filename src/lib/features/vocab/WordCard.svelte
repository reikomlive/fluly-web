<script lang="ts">
	// Non-modal <dialog> with a labelled heading. Side panel above 900 px, bottom sheet below.
	import { onMount, tick, type Component } from 'svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Icon from '$lib/ui/Icon.svelte';
	import { Tts } from '../playback/tts';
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
		focusText();
	}
	function focusText() {
		document.getElementById('lesson-text')?.focus({ preventScroll: true });
	}
	async function choose(level: number) {
		if (await reader.chooseStatus(level)) focusText();
	}

	// Flutter's rank row (translation_card_metadata.dart): New blue, 1 to 4 yellow to red, Known green.
	const RANKS = [0, 1, 2, 3, 4, 5] as const;
	const label = (level: number) => (level === 0 ? t('New') : level === 5 ? t('Known') : String(level));
	const canSpeak = Tts.supported();

	// "Explain with AI": the explanation lives in its own chunk, fetched on the first press. A new word closes it.
	let Explain = $state.raw<Component<{ text: string; target: string; native: string }> | null>(null);
	let explaining = $state(false);
	$effect(() => {
		void card?.cleanId;
		explaining = false;
	});
	async function explain() {
		Explain ??= (await import('./ExplainWord.svelte')).default;
		explaining = true;
	}
</script>

{#if card}
	<dialog bind:this={dialog} class="card" aria-labelledby="card-title" data-testid="word-card" onclose={() => reader.closeCard()}>
		<div class="top">
			{#if canSpeak}
				<Button variant="quiet" class="speak" onclick={() => reader.speakCard()} aria-label={t('Speak')} data-testid="speak"><Icon name="volume" /></Button>
			{/if}
			<h2 id="card-title" lang={reader.view.lang} dir={reader.view.dir}>{card.text}</h2>
			<Button variant="quiet" onclick={close} aria-label={t('Close')} data-close><Icon name="close" /></Button>
		</div>
		<div class="translation" aria-live="polite" aria-busy={card.loading} data-testid="translation">
			{#if card.loading}
				<span class="skeleton" aria-hidden="true"></span>
				<span class="visually-hidden">{t('Translating...')}</span>
			{:else if card.translation}{card.translation}{:else}{t('No translation found')}{/if}
		</div>
		{#if card.baseForm}
			<p class="root" data-testid="root-form">
				<span class="muted">{t('Root: ')}</span><b lang={reader.view.lang} dir={reader.view.dir}>{card.baseForm}</b>{#if card.root}<span class="muted"> ({card.root})</span>{/if}
			</p>
		{/if}
		{#if session.status === 'signed-in' && !card.loading && card.text.length <= 200}
			{#if explaining && Explain}
				<Explain text={card.text} target={reader.lang} native={reader.nativeLanguage} />
			{:else}
				<Button variant="quiet" class="explain-btn" onclick={explain} data-testid="explain-open">{t('Explain with AI')}</Button>
			{/if}
		{/if}
		<p class="rank-title" id="rank-title">{t('Rank word knowledge')}</p>
		<div class="ranks" role="group" aria-labelledby="rank-title">
			{#each RANKS as level (level)}
				<button
					type="button"
					class="rank r{level}"
					class:on={current === level}
					aria-pressed={current === level}
					aria-busy={card.loading || reader.saving}
					onclick={() => choose(level)}
					data-testid={`save-${level}`}
				>
					{#if card.loading}<span class="spin" aria-hidden="true"></span>{/if}
					<span class:dim={card.loading}>{label(level)}</span>
				</button>
			{/each}
		</div>
		{#if session.status !== 'signed-in'}
			<p class="hint">{t('Sign in to keep your words on every device.')}</p>
		{/if}
		<p class="visually-hidden" role="status">{reader.savedMessage}</p>
	</dialog>
{/if}

<style>
	.card {
		position: fixed;
		inset-inline: var(--space-2);
		inset-block: auto calc(var(--lesson-bar-h, 4.25rem) + 0.5rem);
		z-index: 30;
		margin: 0;
		padding: var(--space-4);
		inline-size: auto;
		max-inline-size: 100%;
		box-sizing: border-box;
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
		gap: var(--space-2);
	}
	h2 {
		flex: 1;
		min-inline-size: 0;
		margin: 0;
		overflow-wrap: anywhere;
	}
	.translation {
		font-size: 1.125rem;
		min-block-size: 1.5rem;
		margin-block: var(--space-2);
		white-space: pre-line;
	}
	.skeleton {
		display: block;
		inline-size: 70%;
		block-size: 1.125rem;
		border-radius: var(--radius);
		background: linear-gradient(90deg, var(--c-surface-subtle) 25%, var(--c-border-strong) 50%, var(--c-surface-subtle) 75%);
		background-size: 200% 100%;
		animation: shimmer 1.4s linear infinite;
	}
	@keyframes shimmer {
		to {
			background-position: -200% 0;
		}
	}
	.root {
		font-size: 0.875rem;
	}
	.muted {
		color: var(--c-muted, inherit);
		opacity: 0.75;
	}
	.rank-title {
		margin: var(--space-3) 0 var(--space-2);
		color: var(--c-muted);
		font-size: 0.6875rem;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.ranks {
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		gap: var(--space-1);
	}
	.rank {
		--rank: #2196f3;
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-block-size: 2.75rem;
		padding: 0 2px;
		font: inherit;
		font-size: 0.8125rem;
		font-weight: 600;
		line-height: 1.1;
		overflow-wrap: anywhere;
		color: var(--c-text);
		cursor: pointer;
		background: color-mix(in srgb, var(--rank) 16%, transparent);
		border: 1.5px solid color-mix(in srgb, var(--rank) 60%, transparent);
		border-radius: var(--radius);
		transition: transform var(--duration-fast, 120ms) var(--ease-out);
	}
	.rank:hover {
		background: color-mix(in srgb, var(--rank) 28%, transparent);
	}
	.rank:active {
		transform: scale(0.96);
	}
	/* The selected rank is filled with its colour; dark text keeps every fill above 4.5:1. */
	.rank.on {
		color: #111111;
		background: var(--rank);
		border-color: transparent;
		box-shadow: 0 0 0 2px var(--c-surface-elevated), 0 0 0 4px var(--rank);
	}
	.r0 {
		--rank: #2196f3;
	}
	.r1 {
		--rank: #fbc02d;
	}
	.r2 {
		--rank: #ffa726;
	}
	.r3 {
		--rank: #f57c00;
	}
	.r4 {
		--rank: #ef5350;
	}
	.r5 {
		--rank: #4caf50;
	}
	.dim {
		opacity: 0.35;
	}
	.spin {
		position: absolute;
		inline-size: 0.875rem;
		block-size: 0.875rem;
		border: 2px solid var(--c-text);
		border-inline-end-color: transparent;
		border-radius: 50%;
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.card,
		.skeleton,
		.spin,
		.rank {
			animation: none;
			transition: none;
		}
	}
	.hint {
		color: var(--c-muted);
		font-size: 0.875rem;
		margin-block-end: 0;
	}
</style>
