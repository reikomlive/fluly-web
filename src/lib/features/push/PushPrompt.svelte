<script lang="ts">
	// PushOptInService.onHomeOpened: refreshes the token of people who have push on; otherwise asks once per device, 3 s after the signed-in
	// home opens and only if the person is still on it with nothing else open.
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { toast } from '$lib/ui/toast';
	import { applyPush, dismissPrompt, onHomeOpened } from './push';
	import { pushPrompt } from './prompt-state.svelte';

	const t = i18n.t;
	let open = $state(false);

	onMount(() => {
		let gone = false;
		pushPrompt.active = true;
		void (async () => {
			try {
				if (!(await onHomeOpened()) || gone) return;
				await new Promise((r) => setTimeout(r, 3000));
				// Don't interrupt a lesson or another screen opened in the meantime.
				const here = page.url.pathname === '/home' && !page.url.searchParams.get('tab');
				if (gone || !here || session.status !== 'signed-in' || document.querySelector('dialog[open]')) return;
				open = true;
			} finally {
				if (!open) pushPrompt.active = false;
			}
		})();
		return () => {
			gone = true;
			pushPrompt.active = false;
		};
	});

	async function turnOn() {
		open = false;
		pushPrompt.active = false;
		if (!(await applyPush(true))) toast(t('Could not enable notifications in this browser.'), 5000);
	}
	function notNow() {
		open = false;
		pushPrompt.active = false;
		dismissPrompt();
	}
</script>

{#if open}
	<Modal title={t('Stay on track')} onclose={() => open && notNow()} testid="push-prompt">
		<p>{t('Get push alerts for messages from people you chat with and new episodes from shows you follow.')}</p>
		<div class="row">
			<Button variant="quiet" onclick={notNow} data-testid="push-not-now">{t('Not now')}</Button>
			<Button variant="primary" onclick={turnOn} data-testid="push-turn-on">{t('Turn on')}</Button>
		</div>
	</Modal>
{/if}

<style>
	.row {
		display: flex;
		gap: var(--space-2);
		justify-content: flex-end;
	}
</style>
