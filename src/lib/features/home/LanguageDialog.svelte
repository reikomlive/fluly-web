<script lang="ts">
	// HomeLanguageDialogs.showTargetLanguageSelector / showGuestLanguageSelector: a searchable list, a check on the current
	// language, the native language left out. Picking one writes it (home-actions) and closes the dialog.
	import { searchLanguages } from '$lib/domain/language-list';
	import { i18n } from '$lib/state/i18n.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { current, exclude = null, subtitle = '', onpick, onclose }: { current: string; exclude?: string | null; subtitle?: string; onpick: (code: string) => void; onclose: () => void } = $props();
	const t = i18n.t;
	let query = $state('');
	const shown = $derived(searchLanguages(query, exclude));
	const pick = (code: string) => onpick(code);
</script>

<Modal title={t('Switch Target Language')} {onclose} testid="language-dialog" sheet>
	{#if subtitle}<p class="sub">{subtitle}</p>{/if}
	<label class="search">
		<span class="vh">{t('Search languages...')}</span>
		<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2-4.3-4.3" /></svg>
		<!-- svelte-ignore a11y_autofocus -->
		<input type="search" bind:value={query} placeholder={t('Search languages...')} autofocus onkeydown={(e) => e.key === 'Enter' && shown.length === 1 && pick(shown[0][0])} data-testid="language-search" />
	</label>
	{#if shown.length === 0}
		<p class="none" role="status" data-testid="language-none">{t('No languages found')}</p>
	{:else}
		<ul class="langs" data-testid="language-list">
			{#each shown as [code, name] (code)}
				<li>
					<button type="button" class="lang" class:on={code === current} aria-current={code === current ? 'true' : undefined} onclick={() => pick(code)} data-testid={`pick-${code}`}>
						<span class="code" aria-hidden="true">{code.toUpperCase()}</span>
						<span class="name">{name}</span>
						{#if code === current}
							<svg class="tick" viewBox="0 0 24 24" aria-label={t('Current language')} role="img"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
						{:else}
							<svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
						{/if}
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</Modal>

<style>
	.sub {
		margin: 0 0 var(--space-3);
		color: var(--c-muted);
		font-size: 0.9rem;
	}
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.search {
		position: relative;
		display: block;
		margin-block-end: var(--space-3);
	}
	.search svg {
		position: absolute;
		inset-inline-start: var(--space-3);
		inset-block-start: 50%;
		inline-size: 1.15rem;
		translate: 0 -50%;
		fill: none;
		stroke: var(--c-muted);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
		pointer-events: none;
	}
	input {
		inline-size: 100%;
		box-sizing: border-box;
		min-block-size: 2.75rem;
		padding-inline: 2.5rem var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface-subtle);
		border: 1px solid transparent;
		border-radius: var(--radius);
		transition: border-color var(--duration-fast) var(--ease-out);
	}
	input:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 1px;
		border-color: var(--c-border-strong);
	}
	.langs {
		display: grid;
		gap: var(--space-1);
		max-block-size: min(26rem, 56dvh);
		margin: 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}
	.lang {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		inline-size: 100%;
		min-block-size: 2.75rem;
		padding: var(--space-1) var(--space-3);
		font: inherit;
		color: inherit;
		text-align: start;
		background: transparent;
		border: 1px solid transparent;
		border-radius: var(--radius);
		cursor: pointer;
		transition:
			background var(--duration-fast) var(--ease-out),
			border-color var(--duration-fast) var(--ease-out);
	}
	.lang:hover {
		background: var(--c-accent-soft);
	}
	.lang:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: -2px;
	}
	.lang.on {
		background: var(--c-accent-soft);
		border-color: var(--c-border-strong);
		font-weight: 700;
	}
	.code {
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 2.25rem;
		block-size: 2.25rem;
		font-size: 0.7rem;
		font-weight: 700;
		color: var(--c-accent);
		background: var(--c-surface-subtle);
		border-radius: var(--radius-sm);
	}
	.name {
		flex: 1;
	}
	.tick,
	.go {
		flex: none;
		inline-size: 1.25rem;
		fill: none;
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.tick {
		stroke: var(--c-accent);
	}
	.go {
		stroke: var(--c-muted);
		opacity: 0.6;
	}
	:global([dir='rtl']) .go {
		scale: -1 1;
	}
	.none {
		margin: var(--space-6) 0;
		text-align: center;
		color: var(--c-muted);
	}
</style>
