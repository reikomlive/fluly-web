<script lang="ts">
	import { onMount } from 'svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import type { Notice } from './reader.svelte';

	let { kind, onclose, onsignin }: { kind: NonNullable<Notice>; onclose: () => void; onsignin: () => void } = $props();
	const t = i18n.t;
	let dialog: HTMLDialogElement;
	// Flutter's guest lesson gate is blocking (barrierDismissible: false).
	const blocking = $derived(kind === 'guest-lessons');

	onMount(() => dialog.showModal());
</script>

<dialog
	bind:this={dialog}
	class="dlg"
	aria-labelledby="notice-title"
	oncancel={(e) => blocking && e.preventDefault()}
	onclose={onclose}
	data-testid="notice"
	data-kind={kind}
>
	{#if kind === 'guest-lessons'}
		<h2 id="notice-title">{t('Guest Limit Reached')}</h2>
		<p>You have viewed your 50 free preview lessons. Please login or create an account to continue learning freely!</p>
		<div class="actions">
			<a class="go" href="/" data-sveltekit-reload>{t('Go Home')}</a>
			<Button variant="primary" onclick={onsignin}>{t('Login / Sign Up')}</Button>
		</div>
	{:else if kind === 'guest-lookups'}
		<h2 id="notice-title">{t('Daily Limit Reached')}</h2>
		<p>You have used your 50 free word lookups for today. Sign in to keep learning, or come back tomorrow.</p>
		<div class="actions">
			<Button variant="quiet" onclick={() => dialog.close()}>{t('Close')}</Button>
			<Button variant="primary" onclick={onsignin}>{t('Login / Sign Up')}</Button>
		</div>
	{:else}
		<h2 id="notice-title">{t('Daily Limit Reached')}</h2>
		<p>You have reached today's free dictionary limit. Premium removes the limit.</p>
		<div class="actions">
			<Button variant="quiet" onclick={() => dialog.close()}>{t('Close')}</Button>
			<a class="go" href="https://app.fluly.io/premium">{t('Go Premium')}</a>
		</div>
	{/if}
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
	.actions {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
		flex-wrap: wrap;
	}
	.go {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.75rem;
		padding-inline: var(--space-4);
	}
</style>
