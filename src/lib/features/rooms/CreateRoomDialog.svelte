<script lang="ts">
	// CreateRoomSheet ("Create Conversation"): topic, room language (the full list with flags and search), target proficiency, the member limit
	// (a 2 to 20 slider, or Unlimited, stored as 50) and, for Premium people only, "Paid Session": a 4-digit access code. Free people see the
	// option locked with a hint. The code is never stored in the room: its salted hash goes to rooms/{id}/private/secret in the same batch.
	import { goto } from '$app/navigation';
	import { AVAILABLE_LANGUAGES } from '$lib/domain/language-data';
	import { buildRoomSecret } from '$lib/domain/room-secret';
	import { accessCodeOk, CREATE_LEVELS, newRoomDoc, SEAT_RANGE, seatLimit, shortRoomId } from '$lib/domain/rooms';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import LanguagePicker from '../profile/LanguagePicker.svelte';

	let { onclose, oncreated }: { onclose: () => void; oncreated: () => void } = $props();
	const t = i18n.t;
	const premium = $derived(session.profile?.isPremium === true);
	const nameOf = (code: string) => AVAILABLE_LANGUAGES.find(([c]) => c === code)?.[1] ?? 'English';
	let modal = $state<{ close(): void }>();
	let busy = $state(false);
	let error = $state('');
	let title = $state('');
	let description = $state('');
	let code = $state(AVAILABLE_LANGUAGES.some(([c]) => c === session.profile?.currentLanguage) ? (session.profile?.currentLanguage as string) : 'en');
	let level = $state<string>(CREATE_LEVELS[0]);
	let seats = $state<number>(SEAT_RANGE.start);
	let unlimited = $state(false);
	let paid = $state(false);
	let accessCode = $state('');

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		if (title.trim() === '') return void (error = t('Please enter a topic.'));
		const withCode = premium && paid;
		if (withCode && !accessCodeOk(accessCode)) return void (error = t('Access code must be exactly 4 digits'));
		busy = true;
		error = '';
		try {
			const b = await getBackend();
			let id = shortRoomId(5);
			for (let i = 0; i < 5 && (await b.roomExists(id)); i++) id = shortRoomId(5);
			const password = withCode ? accessCode.trim() : '';
			const secret = password ? await buildRoomSecret(password) : undefined;
			const doc = newRoomDoc({ id, hostId: session.user!.uid, hostName: session.profile?.displayName || null, hostAvatarUrl: session.user?.photoUrl ?? null, xp: Number(session.profile?.doc?.xp ?? 0) || 0, title, description, language: nameOf(code), level, maxMembers: seatLimit(unlimited, seats), password });
			await b.createRoom(id, doc, secret);
			oncreated();
			await goto(`/speak/room/${id}`);
		} catch {
			error = t('Could not create the room. Please try again.');
		}
		busy = false;
	}
</script>

<Modal bind:this={modal} title={t('Create Conversation')} {onclose} testid="rm-dialog">
	<form onsubmit={submit}>
		<label>{t('Topic')}<input bind:value={title} maxlength="80" data-testid="rm-title" /></label>
		<label>{t('Description')}<textarea bind:value={description} rows="2" maxlength="300"></textarea></label>
		<div class="field">
			<span class="lbl" id="rm-lang-l">{t('Room Language')}</span>
			<LanguagePicker title={t('Room Language')} label={t('Room Language')} current={code} onselect={(c) => (code = c)} testid="rm-lang" />
		</div>
		<label>{t('Target Proficiency')}<select bind:value={level} data-testid="rm-new-level">{#each CREATE_LEVELS as l (l)}<option value={l}>{t(l)}</option>{/each}</select></label>
		<div class="field">
			<div class="between">
				<label for="rm-seats" class="lbl">{t('Member Limit')}</label>
				<label class="switch"><b data-testid="rm-seats-value">{unlimited ? t('Unlimited') : seats}</b><input type="checkbox" role="switch" bind:checked={unlimited} aria-label={t('Unlimited')} data-testid="rm-unlimited" /></label>
			</div>
			{#if !unlimited}<input id="rm-seats" type="range" min={SEAT_RANGE.min} max={SEAT_RANGE.max} step="1" bind:value={seats} aria-valuetext={String(seats)} data-testid="rm-seats" />{/if}
		</div>
		<div class="field">
			<label class="switch spread" class:locked={!premium}>
				<span><b>{t('Paid Session')}</b><br /><span class="hint">{t('Require an access code to join.')}</span></span>
				<input type="checkbox" role="switch" bind:checked={paid} disabled={!premium} data-testid="rm-paid-switch" />
			</label>
			{#if !premium}
				<p class="hint" data-testid="rm-paid-locked">{t('Password rooms are a Premium feature.')} <a href="/premium" data-testid="rm-paid-upgrade">{t('Upgrade to Pro')}</a></p>
			{:else if paid}
				<label>{t('Set 4-digit Access Code')}<input bind:value={accessCode} inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" oninput={() => (accessCode = accessCode.replace(/\D/g, ''))} data-testid="rm-code" /></label>
			{/if}
		</div>
		{#if error}<p role="alert" data-testid="rm-error">{error}</p>{/if}
		<div class="row"><Button variant="quiet" onclick={() => modal?.close()}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={busy} data-testid="rm-submit">{t('Go Live')}</Button></div>
	</form>
</Modal>

<style>
	p {
		margin: 0;
	}
	form {
		display: grid;
		gap: var(--space-2);
	}
	label,
	.field {
		display: grid;
		gap: var(--space-1);
	}
	.lbl {
		font-weight: 600;
	}
	.between,
	.switch {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		justify-content: space-between;
	}
	.switch.spread {
		min-block-size: 2.75rem;
	}
	.switch input[type='checkbox'] {
		inline-size: 1.25rem;
		block-size: 1.25rem;
	}
	.locked {
		opacity: 0.7;
	}
	.hint {
		font-size: 0.875rem;
		color: var(--c-muted);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: flex-end;
		margin-block-start: var(--space-3);
	}
	input:not([type='checkbox']):not([type='range']),
	select,
	textarea {
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
</style>
