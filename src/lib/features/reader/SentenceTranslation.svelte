<script lang="ts">
	// SentenceModeView._buildTranslationSection: under the sentence card, "Translate Sentence" asks Google and MyMemory in parallel
	// (handleTranslationToggle); MyMemory shows first and larger, Google beneath it. The button then hides it; when both fail,
	// "Retry Translation". A new sentence starts hidden again (the navigation mixin resets the translation).
	// The panel is moved right after the server-rendered #lesson-text, so it sits under the one visible sentence.
	import { getLangCode } from '$lib/domain/language';
	import { i18n } from '$lib/state/i18n.svelte';
	import { googleTranslate, myMemoryTranslate } from '../vocab/translate';

	let { text, index, source, target, known = null }: { text: string; index: number; source: string; target: string; known?: string | null } = $props();
	const t = i18n.t;

	type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error' } | { kind: 'shown'; myMemory: string | null; google: string | null };
	let state = $state<State>({ kind: 'idle' });
	let request = 0;

	// Another sentence (or lesson text): back to the button.
	$effect.pre(() => {
		void index;
		void text;
		request++;
		state = { kind: 'idle' };
	});

	const quiet = (p: Promise<string | null>) => p.catch(() => null);

	async function toggle(): Promise<void> {
		if (state.kind === 'shown') {
			state = { kind: 'idle' };
			return;
		}
		if (state.kind === 'loading') return;
		// A Tatoeba sentence already has its translation in the learner's language (ContentController reads metadata.nativeTranslations): it shows
		// at once in the larger slot and nothing is asked of Google or MyMemory (Flutter also asks Google in the background; the web saves the call).
		if (known) {
			request++;
			state = { kind: 'shown', myMemory: known, google: null };
			return;
		}
		const s = getLangCode(source);
		const to = getLangCode(target);
		const id = ++request;
		state = { kind: 'loading' };
		const [google, myMemory] = s === to ? [null, null] : await Promise.all([quiet(googleTranslate(text, s, to)), quiet(myMemoryTranslate(text, s, to))]);
		if (id !== request) return;
		// The same answer twice reads as one.
		const mm = myMemory && google && myMemory.trim().toLowerCase() === google.trim().toLowerCase() ? null : myMemory;
		state = google || mm ? { kind: 'shown', myMemory: mm, google } : { kind: 'error' };
	}

	/** Puts the panel right after the lesson text (the article is server-rendered; this component loads later with the reader). */
	function afterText(node: HTMLElement) {
		document.getElementById('lesson-text')?.after(node);
		return { destroy: () => node.remove() };
	}
</script>

<div class="sentence-tr" use:afterText data-testid="sentence-translation">
	<div class="out" aria-live="polite">
		{#if state.kind === 'shown'}
			{#if state.myMemory}<p class="mm" lang={getLangCode(target)} dir="auto" data-testid="sentence-tr-mymemory">{state.myMemory}</p>{/if}
			{#if state.google}<p class="google" lang={getLangCode(target)} dir="auto" data-testid="sentence-tr-google">{state.google}</p>{/if}
		{/if}
	</div>
	{#if state.kind === 'loading'}
		<span class="spin" role="status" aria-label={t('Loading...')} data-testid="sentence-tr-loading"></span>
	{:else if state.kind === 'error'}
		<button type="button" class="btn" onclick={toggle} data-testid="sentence-tr-retry">{t('Retry Translation')}</button>
	{:else}
		<button type="button" class="btn" onclick={toggle} aria-expanded={state.kind === 'shown'} data-testid="sentence-tr-toggle">
			{#if state.kind === 'shown'}
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /></svg>
				{t('Hide Translation')}
			{:else}
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h8M8 3v2M6 5c0 4 3 7 6 8M10 5c0 4-3 8-6 9M13 21l4-9 4 9M14.5 18h5" /></svg>
				{t('Translate Sentence')}
			{/if}
		</button>
	{/if}
</div>

<style>
	.sentence-tr {
		display: grid;
		justify-items: center;
		gap: var(--space-2);
		margin-block: 0 var(--space-6);
		text-align: center;
	}
	.out:empty {
		display: none;
	}
	.out p {
		margin: 0 0 var(--space-2);
		font-style: italic;
	}
	.mm {
		color: var(--c-muted);
		font-size: 1.05rem;
	}
	.google {
		color: var(--c-muted);
		font-size: 0.95rem;
		opacity: 0.8;
	}
	.btn {
		display: inline-flex;
		gap: var(--space-2);
		align-items: center;
		padding: var(--space-2) var(--space-3);
		color: var(--c-muted);
		font: inherit;
		font-size: 0.95rem;
		background: none;
		border: 0;
		border-radius: 999px;
		cursor: pointer;
	}
	.btn:hover {
		color: var(--c-text);
		background: var(--c-surface-subtle);
	}
	.btn:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	svg {
		inline-size: 1.1rem;
		block-size: 1.1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.spin {
		inline-size: 1.25rem;
		block-size: 1.25rem;
		border: 2px solid currentColor;
		border-inline-end-color: transparent;
		border-radius: 50%;
		opacity: 0.6;
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation-duration: 2.4s;
		}
	}
</style>
