<script lang="ts">
	// RoomCard (widgets/cards/room_card.dart): flag, "Language (Level)", the seat counter and the "..." menu, the topic, a grid of up to 10 places
	// (host first, empty places dotted, "+N" when more are in), and the join button: Join and talk, Room Full, Banned (Request Entry), or, for the
	// room whose call I am in, Return to room. The menu has Share Room (the recent-chats sheet), End Session & Delete Room (host) and Report Room.
	import { goto } from '$app/navigation';
	import { languageFlag } from '$lib/domain/flags';
	import { needsPassword, ROOM_REPORT_REASONS, roomCardModel, roomReport, type ChatRoom, type RoomReportReason } from '$lib/domain/rooms';
	import { roomShareLink, roomShareText } from '$lib/domain/chat';
	import { getBackend } from '$lib/firebase/backend';
	import { activeCall } from '$lib/state/active-call.svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { toast } from '$lib/ui/toast';
	import LessonShareBody from '../inbox/LessonShareBody.svelte';
	import LeaveConfirm from './LeaveConfirm.svelte';

	let { room }: { room: ChatRoom } = $props();
	const t = i18n.t;
	const me = $derived(session.user?.uid ?? '');
	const call = $derived(activeCall.session);
	const inCall = $derived(!!call && call.roomId === room.id && (call.phase === 'live' || call.phase === 'connecting'));
	const m = $derived(roomCardModel(room, me, inCall));
	const href = $derived(`/speak/room/${encodeURIComponent(room.id)}`);
	const reasonLabel = (r: RoomReportReason) => (r === 'Spam' ? t('Spam') : r === 'Abusive Language' ? t('Abusive Language') : r === 'Inappropriate Content' ? t('Inappropriate Content') : t('Other'));

	let joining = $state(false);
	let menu = $state(false);
	let menuModal = $state<{ close(): void }>();
	let reportModal = $state<{ close(): void }>();
	let next: 'share' | 'end' | 'report' | null = null;
	let sub = $state<'share' | 'end' | 'report' | null>(null);
	let report = $state({ reason: 'Spam' as RoomReportReason, description: '', sending: false, failed: false });
	let menuButton: HTMLButtonElement;

	function join(e: MouseEvent) {
		if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		joining = true;
		void goto(href).finally(() => (joining = false));
	}
	function pick(what: 'share' | 'end' | 'report') {
		next = what;
		menuModal?.close();
	}
	// the menu closes first (the browser returns focus to the "..." button), then the chosen dialog opens
	function menuClosed() {
		menu = false;
		sub = next;
		next = null;
		if (sub === 'report') report = { reason: 'Spam', description: '', sending: false, failed: false };
	}
	function subClosed() {
		sub = null;
		queueMicrotask(() => menuButton?.focus());
	}
	async function endRoom() {
		sub = null;
		if (call && call.roomId === room.id) await call.endCall();
		else await (await getBackend()).deleteRoom(room.id).catch(() => toast(t('That did not work. Please try again.')));
	}
	async function sendReport(e: SubmitEvent) {
		e.preventDefault();
		if (report.sending || !me) return;
		report.sending = true;
		report.failed = false;
		try {
			await (await getBackend()).reportRoom(roomReport(room.id, me, report.reason, report.description));
			toast(t('Thank you. The report was sent.'));
			reportModal?.close();
		} catch {
			report.sending = false;
			report.failed = true;
		}
	}
</script>

<article class="card" data-testid="rm-room" data-join={m.join} aria-label={room.title}>
	<div class="top">
		<span class="lang"><span aria-hidden="true">{languageFlag(room.language)}</span> <b data-testid="rc-lang">{room.language} ({room.level})</b></span>
		<span class="right">
			{#if needsPassword(room)}<span class="lock" data-testid="rc-lock" title={t('Password')}><span aria-hidden="true">🔒</span><span class="sr">{t('Password')}</span></span>{/if}
			<span class="count" class:full={m.full} data-testid="rc-count">
				<span aria-hidden="true">🎙</span>
				{m.count}/{m.unlimited ? t('Unlimited') : m.max}
			</span>
			<button type="button" class="more" bind:this={menuButton} aria-haspopup="dialog" aria-label={t('Room options')} onclick={() => (menu = true)} data-testid="rc-menu">
				<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
			</button>
		</span>
	</div>
	<h3 class="title" data-testid="rc-title">{room.title}</h3>
	<ul class="grid" aria-label={t('{count} in live', { count: m.count })} data-testid="rc-grid">
		{#each m.cells as c, i (i)}
			{#if c.kind === 'member'}
				<li class="cell" data-testid="rc-member">
					<span class="ring" class:host={c.isHost}><Avatar name={c.member.displayName ?? '?'} src={c.member.avatarUrl} size={48} /></span>
					<span class="sub" class:host={c.isHost}>{c.isHost ? t('Host') : `${c.member.xp ?? 0} XP`}</span>
					<span class="sr">{c.member.displayName ?? ''}</span>
				</li>
			{:else if c.kind === 'others'}
				<li class="cell" data-testid="rc-others"><span class="more-n">+{c.count}</span></li>
			{:else}
				<li class="cell" aria-hidden="true" data-testid="rc-empty"><span class="empty"></span></li>
			{/if}
		{/each}
	</ul>
	{#if m.join === 'full'}
		<button type="button" class="join off" disabled data-testid="rc-join"><span aria-hidden="true">🔒</span> {t('Room Full')}</button>
	{:else}
		<a class="join" class:banned={m.join === 'banned'} {href} onclick={join} aria-disabled={joining} data-testid="rc-join">
			{#if joining}{t('Joining...')}{:else if m.join === 'in-call'}{t('Return to room')}{:else if m.join === 'banned'}<span aria-hidden="true">⛔</span> {t('Banned (Request Entry)')}{:else}<span aria-hidden="true">🎙</span> {t('Join and talk')}{/if}
		</a>
	{/if}
</article>

{#if menu}
	<Modal bind:this={menuModal} title={room.title} sheet onclose={menuClosed} testid="rc-menu-dialog">
		<ul class="items">
			<li><button type="button" onclick={() => pick('share')} data-testid="rc-share"><b>{t('Share Room')}</b><span>{t('Invite others to join this session')}</span></button></li>
			{#if m.isHost}
				<li><button type="button" class="danger" onclick={() => pick('end')} data-testid="rc-end"><b>{t('End Session & Delete Room')}</b><span>{t('This will remove the room for everyone')}</span></button></li>
			{:else if me}
				<li><button type="button" onclick={() => pick('report')} data-testid="rc-report"><b>{t('Report Room')}</b></button></li>
			{/if}
		</ul>
	</Modal>
{/if}
{#if sub === 'share'}
	<Modal title={t('Share Room')} sheet onclose={subClosed} testid="rc-share-dialog">
		<LessonShareBody title={room.title} text={roomShareText(room)} link={roomShareLink(room.id)} onclose={subClosed} />
	</Modal>
{:else if sub === 'end'}
	<LeaveConfirm isHost onconfirm={() => void endRoom()} oncancel={subClosed} />
{:else if sub === 'report'}
	<Modal bind:this={reportModal} title={t('Report Room')} onclose={subClosed} testid="rc-report-dialog">
		<form onsubmit={sendReport} class="form">
			<fieldset>
				<legend class="sr">{t('Report Room')}</legend>
				{#each ROOM_REPORT_REASONS as r (r)}
					<label class="radio"><input type="radio" name={`rc-reason-${room.id}`} value={r} bind:group={report.reason} data-testid="rc-report-reason" />{reasonLabel(r)}</label>
				{/each}
			</fieldset>
			<label>{t('Description (Optional)')}<input bind:value={report.description} maxlength="2000" data-testid="rc-report-text" /></label>
			{#if report.failed}<p role="alert">{t('That did not work. Please try again.')}</p>{/if}
			<div class="row"><Button variant="quiet" onclick={() => reportModal?.close()}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={report.sending} data-testid="rc-report-send">{t('Report')}</Button></div>
		</form>
	</Modal>
{/if}

<style>
	.card {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-3);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 1.25rem;
		box-shadow: var(--c-shadow);
	}
	.top,
	.right,
	.lang {
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}
	.top {
		justify-content: space-between;
	}
	.title {
		margin: 0;
		font-size: 1.0625rem;
		font-weight: 900;
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
	}
	.count {
		display: inline-flex;
		gap: 0.25rem;
		align-items: center;
		padding: 0.375rem 0.625rem;
		font-size: 0.8125rem;
		font-weight: 800;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 0.625rem;
	}
	.count.full {
		color: var(--c-error);
		background: color-mix(in srgb, var(--c-error) 12%, transparent);
	}
	.lock {
		font-size: 0.875rem;
	}
	.more {
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: inherit;
		background: none;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	.more svg {
		inline-size: 1.25rem;
		fill: currentColor;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: var(--space-3);
		margin: var(--space-2) 0;
		padding: 0;
		list-style: none;
	}
	.cell {
		display: grid;
		justify-items: center;
		align-content: start;
		gap: 0.25rem;
		min-inline-size: 0;
	}
	.ring {
		display: inline-grid;
		border: 2px solid transparent;
		border-radius: 50%;
	}
	.ring.host {
		border-color: var(--c-accent);
	}
	.sub {
		font-size: 0.6875rem;
		font-weight: 700;
		color: var(--c-muted);
		white-space: nowrap;
	}
	.sub.host {
		color: var(--c-accent);
	}
	.empty,
	.more-n {
		display: grid;
		place-items: center;
		inline-size: 3rem;
		block-size: 3rem;
		border-radius: 50%;
	}
	.empty {
		border: 1px dashed var(--c-border-strong);
	}
	.more-n {
		font-size: 0.75rem;
		font-weight: 700;
		background: var(--c-accent-soft);
	}
	.join {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		justify-content: center;
		min-block-size: 2.75rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		font-weight: 900;
		color: var(--c-accent);
		text-decoration: none;
		background: var(--c-accent-soft);
		border: 1px dashed var(--c-accent);
		border-radius: 0.75rem;
		cursor: pointer;
	}
	.join.banned {
		color: var(--c-error);
		border-color: var(--c-error);
		background: color-mix(in srgb, var(--c-error) 8%, transparent);
	}
	.join.off {
		color: var(--c-muted);
		border-color: transparent;
		background: var(--c-surface-subtle);
		cursor: not-allowed;
	}
	.items {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.items button {
		display: grid;
		gap: 0.125rem;
		inline-size: 100%;
		min-block-size: 2.75rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		text-align: start;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
	.items button span {
		font-size: 0.875rem;
		color: var(--c-muted);
	}
	.items .danger {
		color: var(--c-error);
	}
	.items .danger span {
		color: inherit;
	}
	.form {
		display: grid;
		gap: var(--space-2);
	}
	fieldset {
		display: grid;
		gap: var(--space-1);
		margin: 0;
		padding: 0;
		border: 0;
	}
	label {
		display: grid;
		gap: var(--space-1);
	}
	label.radio {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		min-block-size: 2.75rem;
	}
	.form input:not([type='radio']) {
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
	}
	p {
		margin: 0;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
