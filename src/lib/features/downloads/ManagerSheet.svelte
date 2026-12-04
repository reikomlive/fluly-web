<script lang="ts">
	// The Library app bar's "Download manager": the manager in a sheet of its own.
	import { i18n } from '$lib/state/i18n.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import ManagerBody from './ManagerBody.svelte';

	let { onclose }: { onclose: () => void } = $props();
	const t = i18n.t;
	let modal: Modal;
</script>

<Modal bind:this={modal} title={t('Offline downloads')} {onclose} sheet dismissible testid="download-manager-sheet">
	<ManagerBody onclose={() => modal.close()} />
</Modal>
