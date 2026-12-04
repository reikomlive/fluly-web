<script lang="ts">
	// LeaveConfirmDialog: "Leave Room?" for a guest, "End Session?" for the host (which disconnects everyone and deletes the room).
	import { i18n } from '$lib/state/i18n.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { isHost, onconfirm, oncancel }: { isHost: boolean; onconfirm: () => void; oncancel: () => void } = $props();
	const t = i18n.t;
	let modal: Modal;
</script>

<Modal bind:this={modal} title={isHost ? t('End Session?') : t('Leave Room?')} onclose={oncancel} testid="rv-leave-dialog">
	<p>{isHost ? t('This will disconnect everyone.') : t('Stop watching?')}</p>
	<div class="row">
		<Button variant="quiet" onclick={() => modal.close()} data-testid="rv-leave-cancel">{t('Cancel')}</Button>
		<Button variant="primary" onclick={onconfirm} data-testid="rv-leave-confirm">{isHost ? t('End Session') : t('Leave')}</Button>
	</div>
</Modal>

<style>
	p {
		margin: 0;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-block-start: var(--space-4);
	}
</style>
