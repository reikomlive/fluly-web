<script lang="ts">
	// UserSafetyMenu: a "More options" button with Block (or Unblock) and Report, for a profile or a chat. Nothing is drawn for guests or
	// for your own profile. Block asks first, Report asks what happened, and the result is said in a short status message.
	import { tick } from 'svelte';
	import { isBlocked, reportReason, REPORT_REASON_MAX } from '$lib/domain/safety';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { blockPerson, reportPerson, unblockPerson } from './safety';

	let { userId, userName }: { userId: string; userName: string } = $props();
	const t = i18n.t;
	const visible = $derived(session.status === 'signed-in' && !!session.user && session.user.uid !== userId);
	const blocked = $derived(isBlocked(session.profile?.doc, userId));

	let open = $state(false);
	let dialog = $state<'block' | 'report' | null>(null);
	let reason = $state('');
	let busy = $state(false);
	let message = $state('');
	let root = $state<HTMLElement>();
	let trigger = $state<HTMLButtonElement>();
	let timer: ReturnType<typeof setTimeout> | undefined;

	const say = (text: string) => {
		message = text;
		clearTimeout(timer);
		timer = setTimeout(() => (message = ''), 6000);
	};
	const items = () => [...(root?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];

	async function toggle() {
		open = !open;
		if (open) {
			await tick();
			items()[0]?.focus();
		}
	}
	function close(refocus = true) {
		open = false;
		if (refocus) trigger?.focus();
	}
	function onkeydown(e: KeyboardEvent) {
		if (!open) return;
		if (e.key === 'Escape') {
			e.stopPropagation();
			close();
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const all = items();
			const i = all.indexOf(document.activeElement as HTMLButtonElement);
			all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
		} else if (e.key === 'Tab') open = false;
	}
	const closeDialog = () => {
		dialog = null;
		reason = '';
		void tick().then(() => trigger?.focus());
	};

	async function unblock() {
		close();
		if (!(await unblockPerson(userId))) say(t('Could not unblock this person. Please try again.'));
	}
	async function confirmBlock() {
		busy = true;
		const saved = await blockPerson(userId);
		busy = false;
		closeDialog();
		say(saved ? t('{name} is blocked.', { name: userName }) : t('Could not block this person. Please try again.'));
	}
	async function sendReport(e: SubmitEvent) {
		e.preventDefault();
		const text = reportReason(reason);
		if (!text) return;
		busy = true;
		const saved = await reportPerson(userId, text);
		busy = false;
		closeDialog();
		say(saved ? t('Thanks. We will review your report.') : t('Could not send your report. Please try again.'));
	}
	const choose = (kind: 'block' | 'report') => {
		open = false;
		dialog = kind;
	};
</script>

<svelte:window onpointerdown={(e) => open && root && !root.contains(e.target as Node) && (open = false)} />

{#if visible}
	<div class="safety" bind:this={root} {onkeydown} role="presentation">
		<button type="button" class="trigger" bind:this={trigger} onclick={toggle} aria-haspopup="menu" aria-expanded={open} aria-label={t('More options')} data-testid="safety-menu">
			<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
		</button>
		{#if open}
			<div class="pop" role="menu" aria-label={t('More options')} data-testid="safety-pop">
				{#if blocked}
					<button type="button" role="menuitem" onclick={unblock} data-testid="safety-unblock">{t('Unblock')}</button>
				{:else}
					<button type="button" role="menuitem" onclick={() => choose('block')} data-testid="safety-block">{t('Block')}</button>
				{/if}
				<button type="button" role="menuitem" onclick={() => choose('report')} data-testid="safety-report">{t('Report')}</button>
			</div>
		{/if}
	</div>
{/if}

{#if dialog === 'block'}
	<Modal title={t('Block {name}?', { name: userName })} onclose={closeDialog} testid="safety-block-dialog">
		<p class="msg">{t("They won't be able to message you, and you won't see their posts or chats. You can undo this in Settings.")}</p>
		<div class="row">
			<Button variant="quiet" onclick={closeDialog} data-testid="safety-cancel">{t('Cancel')}</Button>
			<Button variant="primary" onclick={confirmBlock} disabled={busy} data-testid="safety-confirm-block">{t('Block')}</Button>
		</div>
	</Modal>
{:else if dialog === 'report'}
	<Modal title={t('Report {name}', { name: userName })} onclose={closeDialog} testid="safety-report-dialog">
		<form onsubmit={sendReport}>
			<label class="sr" for="safety-reason">{t('What happened?')}</label>
			<textarea id="safety-reason" bind:value={reason} rows="3" maxlength={REPORT_REASON_MAX} placeholder={t('What happened?')} data-testid="safety-reason"></textarea>
			<p class="count" aria-hidden="true">{reason.length} / {REPORT_REASON_MAX}</p>
			<div class="row">
				<Button variant="quiet" onclick={closeDialog}>{t('Cancel')}</Button>
				<Button type="submit" variant="primary" disabled={busy || reportReason(reason) === null} data-testid="safety-send-report">{t('Report')}</Button>
			</div>
		</form>
	</Modal>
{/if}

<p class="toast" class:on={message !== ''} role="status" data-testid="safety-status">{message}</p>

<style>
	.safety {
		position: relative;
	}
	.trigger {
		display: grid;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-muted);
		background: var(--c-surface);
		border: 1.5px solid var(--c-border);
		border-radius: 999px;
		cursor: pointer;
		transition:
			border-color var(--duration-fast) var(--ease-out),
			background var(--duration-fast) var(--ease-out),
			color var(--duration-fast) var(--ease-out);
	}
	.trigger:hover,
	.trigger[aria-expanded='true'] {
		color: var(--c-accent);
		border-color: var(--c-border-strong);
		background: var(--c-accent-soft);
	}
	.trigger:focus-visible,
	.pop button:focus-visible,
	textarea:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	svg {
		inline-size: 1.25rem;
		fill: currentColor;
	}
	.pop {
		position: absolute;
		inset-inline-end: 0;
		inset-block-start: calc(100% + var(--space-2));
		z-index: 60;
		display: grid;
		min-inline-size: 11rem;
		padding: var(--space-2);
		background: var(--c-surface-elevated);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow-hover);
		animation: pop var(--duration-fast) var(--ease-out);
	}
	.pop button {
		min-block-size: 2.75rem;
		padding-inline: var(--space-3);
		font: inherit;
		font-weight: 600;
		text-align: start;
		color: var(--c-text);
		background: none;
		border: 0;
		border-radius: var(--radius);
		cursor: pointer;
		transition: background var(--duration-fast) var(--ease-out);
	}
	.pop button:hover {
		background: var(--c-accent-soft);
	}
	.msg {
		margin: 0 0 var(--space-4);
		color: var(--c-muted);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: var(--space-2);
	}
	textarea {
		box-sizing: border-box;
		inline-size: 100%;
		padding: var(--space-3);
		font: inherit;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
		resize: vertical;
	}
	.count {
		margin: var(--space-1) 0 var(--space-3);
		color: var(--c-muted);
		font-size: 0.8125rem;
		text-align: end;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	/* The status message: always in the page (so a screen reader announces it), seen only while it has text. */
	.toast {
		position: fixed;
		inset-inline: var(--space-4);
		inset-block-end: var(--space-6);
		z-index: 80;
		inline-size: fit-content;
		max-inline-size: calc(100vw - 2rem);
		margin: 0 auto;
		padding: var(--space-3) var(--space-4);
		color: var(--c-accent-text);
		font-weight: 600;
		background: #312e81;
		border: 1px solid var(--c-border-strong);
		border-radius: var(--radius);
		box-shadow: var(--c-shadow-hover);
		visibility: hidden;
		opacity: 0;
		transition: opacity var(--duration-base) var(--ease-out);
	}
	.toast.on {
		visibility: visible;
		opacity: 1;
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: translateY(-4px) scale(0.98);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pop {
			animation: none;
		}
		.trigger,
		.pop button,
		.toast {
			transition: none;
		}
	}
</style>
