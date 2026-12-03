<script lang="ts">
	// "+ Import" (home_fabs.dart, library_screen.dart FAB). Signed in: opens the import dialog, whose code loads on the first click.
	// Guests: Flutter's "Account Required" dialog, then sign in.
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { uid, language, floating = false, onsignin }: { uid: string | null; language: string; floating?: boolean; onsignin: () => void } = $props();
	const t = i18n.t;
	let Dialog = $state<typeof import('./ImportDialog.svelte').default | null>(null);
	let open = $state(false);
	let needsAccount = $state(false);

	async function start() {
		if (!uid) {
			needsAccount = true;
			return;
		}
		Dialog ??= (await import('./ImportDialog.svelte')).default;
		open = true;
	}
</script>

<button type="button" class="import" class:floating onclick={() => void start()} data-testid={floating ? 'import-fab' : 'import-open'}>
	<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
	{t('Import')}
</button>

{#if open && Dialog && uid}<Dialog {uid} {language} onclose={() => (open = false)} />{/if}

{#if needsAccount}
	<Modal title={t('Account Required')} onclose={() => (needsAccount = false)} testid="import-account">
		<p>{t('Please login to access this feature.')}</p>
		<div class="actions">
			<Button variant="quiet" onclick={() => (needsAccount = false)}>{t('Cancel')}</Button>
			<Button variant="primary" onclick={() => ((needsAccount = false), onsignin())} data-testid="import-account-signin">{t('Sign in')}</Button>
		</div>
	</Modal>
{/if}

<style>
	.import {
		display: inline-flex;
		align-items: center;
		gap: var(--space-2);
		padding: 0.55rem 1.1rem 0.55rem 0.85rem;
		font: inherit;
		font-weight: 700;
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border: 0;
		border-radius: 999px;
		box-shadow: 0 6px 18px color-mix(in srgb, var(--c-accent) 35%, transparent);
		cursor: pointer;
		transition:
			transform var(--duration-fast) var(--ease-out),
			box-shadow var(--duration-fast) var(--ease-out);
	}
	.import:hover {
		transform: translateY(-1px);
		box-shadow: 0 10px 24px color-mix(in srgb, var(--c-accent) 45%, transparent);
	}
	.import:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 3px;
	}
	svg {
		inline-size: 1.15rem;
		block-size: 1.15rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.4;
		stroke-linecap: round;
	}
	/* Home: bottom centre of the screen like Flutter's FAB, above the now-playing bar. */
	.floating {
		position: fixed;
		z-index: 24;
		inset-block-end: calc(1.25rem + env(safe-area-inset-bottom));
		inset-inline-start: 50%;
		translate: -50% 0;
	}
	/* Above the now-playing bar when it is showing. */
	:global(:root:has([data-testid='now-playing'])) .floating {
		inset-block-end: calc(5.5rem + env(safe-area-inset-bottom));
	}
	/* The daily reminder takes the bottom of the screen: the pill steps aside until it is closed (Library keeps its button). */
	:global(:root:has([data-testid='daily-reminder'], [data-testid='rem-hint'])) .floating {
		display: none;
	}
	@media (min-width: 769px) {
		/* Centred on the content column, not on the window (the sidebar takes the left). */
		.floating {
			inset-inline-start: calc(50% + 2.75rem);
		}
	}
	@media (min-width: 1200px) {
		.floating {
			inset-inline-start: calc(50% + 7.5rem);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.import,
		.import:hover {
			transition: none;
			transform: none;
		}
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: var(--space-2);
		margin-block-start: var(--space-4);
	}
</style>
