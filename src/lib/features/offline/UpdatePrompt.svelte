<script lang="ts">
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import type { UpdateHandle } from './register';

	let { handle: initial }: { handle: UpdateHandle } = $props();
	const t = i18n.t;
	let handle = $state<UpdateHandle | null>(initial);
	let busy = $state(false);
</script>

{#if handle}
	<div class="update" role="status" data-testid="sw-update">
		<span>{t('A new version of Fluly is ready.')}</span>
		<Button
			variant="primary"
			disabled={busy}
			onclick={() => {
				busy = true;
				handle?.apply();
			}}
			data-testid="sw-reload">{t('Reload to update')}</Button>
		<Button variant="quiet" onclick={() => (handle = null)}>{t('Later')}</Button>
	</div>
{/if}

<style>
	.update {
		position: fixed;
		inset-inline: var(--space-3);
		inset-block-start: calc(var(--space-3) + env(safe-area-inset-top, 0px));
		z-index: 40;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		justify-content: space-between;
		max-inline-size: 36rem;
		margin-inline: auto;
		padding: var(--space-3) var(--space-4);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		box-shadow: 0 6px 24px rgb(0 0 0 / 0.18);
	}
</style>
