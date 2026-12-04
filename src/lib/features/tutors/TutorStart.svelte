<script lang="ts">
	// TutorPasswordDialogs.showHostSetup + TutorCardJoinHandler.joinTutorSession (host): "Start Session" with an optional 4-digit code, then the class room
	// rooms/{tutor.id} (roomType tutor_session, 10 places) is created with the tutor as host and the host enters it. The code is stored as the same salted
	// hash as any room code. When the class is already live the host just goes back into it.
	import { goto } from '$app/navigation';
	import { buildRoomSecret } from '$lib/domain/room-secret';
	import { accessCodeOk } from '$lib/domain/rooms';
	import { tutorRoomDoc, type Tutor } from '$lib/domain/tutors';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { tutor, live, onclose }: { tutor: Tutor; live: boolean; onclose: () => void } = $props();
	const t = i18n.t;
	let modal = $state<{ close(): void }>();
	let code = $state('');
	let busy = $state(false);
	let error = $state('');

	async function start(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		const pass = code.trim();
		if (!live && pass !== '' && !accessCodeOk(pass)) return void (error = t('Access code must be exactly 4 digits'));
		busy = true;
		error = '';
		try {
			if (!live) {
				const b = await getBackend();
				// an old class room (the host is gone) is removed with its secret first, so no old code stays
				if (await b.roomExists(tutor.id)) await b.deleteRoom(tutor.id);
				const secret = pass ? await buildRoomSecret(pass) : undefined;
				await b.createRoom(tutor.id, tutorRoomDoc({ tutor, hostAvatarUrl: session.user?.photoUrl ?? null, xp: Number(session.profile?.doc?.xp ?? 0) || 0, password: pass }), secret);
			}
			await goto(`/speak/room/${encodeURIComponent(tutor.id)}`);
		} catch {
			error = t('Could not start the session. Please try again.');
			busy = false;
		}
	}
</script>

<Modal bind:this={modal} title={t('Start Session')} {onclose} testid="tt-start">
	<form onsubmit={start}>
		{#if live}
			<p>{t('Your class is live. Go back into it.')}</p>
		{:else}
			<label>{t('Access Code (Optional)')}<input bind:value={code} inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="1234" oninput={() => (code = code.replace(/\D/g, ''))} data-testid="tt-code" /></label>
		{/if}
		{#if error}<p role="alert" data-testid="tt-start-error">{error}</p>{/if}
		<div class="row"><Button variant="quiet" onclick={() => modal?.close()}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={busy} data-testid="tt-start-live">{t('Start Live')}</Button></div>
	</form>
</Modal>

<style>
	p {
		margin: 0;
	}
	label {
		display: grid;
		gap: var(--space-1);
	}
	input {
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-block-start: var(--space-4);
	}
</style>
