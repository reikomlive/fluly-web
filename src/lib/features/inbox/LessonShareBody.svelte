<script lang="ts">
	// The body of the lesson share sheet (ShareBottomSheet): one tap sends the lesson link to a recent private chat, Copy Link, and the system
	// share where the browser has one. Used inside a Modal by the inbox lesson card and by the lesson options menu.
	// Without `conversations` it reads the person's chat list once (the options menu does not have it open).
	import { onDestroy } from 'svelte';
	import { lessonShareLink, lessonShareText, parseConversation, shareTargets, type Conversation } from '$lib/domain/chat';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import { toast } from '$lib/ui/toast';

	// `text` and `link` replace the lesson message and link (the room invitation reuses this sheet).
	let { lessonId = '', title, text, link: linkOverride, conversations, onclose, onsystemshare }: { lessonId?: string; title: string; text?: string; link?: string; conversations?: readonly Conversation[]; onclose: () => void; onsystemshare?: () => void } = $props();
	const t = i18n.t;
	let loaded = $state.raw<Conversation[] | null>(null);
	let sendingTo = $state<string[]>([]);
	let note = $state('');
	let stop = () => {};
	onDestroy(() => stop());

	const me = $derived(session.user?.uid ?? '');
	$effect(() => {
		if (conversations || !me) return;
		let off = false;
		void getBackend().then((b) => {
			if (off) return;
			stop = b.watchInbox(me, (docs) => (loaded = docs.map((d) => parseConversation(d.id, d.data))), () => (loaded ??= []));
		});
		return () => {
			off = true;
			stop();
		};
	});
	const list = $derived(conversations ?? loaded ?? (me ? null : []));
	const blocked = $derived(Array.isArray(session.profile?.doc.blockedUsers) ? (session.profile!.doc.blockedUsers as string[]) : []);
	const targets = $derived(list ? shareTargets(list, me, blocked) : []);
	const link = $derived(linkOverride ?? lessonShareLink(lessonId));
	const message = $derived(text ?? lessonShareText(title, lessonId));

	async function sendTo(target: (typeof targets)[number]) {
		if (sendingTo.includes(target.id)) return;
		sendingTo = [...sendingTo, target.id];
		note = '';
		try {
			const result = await (await getBackend()).sendChatMessage({ chatId: target.chatId, senderId: me, text: message, senderName: session.profile?.displayName || 'User', senderPhoto: session.user?.photoUrl ?? null, otherName: target.name, otherPhoto: target.photo });
			if (result === 'sent') {
				toast(t('Sent to {name}', { name: target.name }));
				onclose();
				return;
			}
			note = t('Could not send to {name}.', { name: target.name });
		} catch {
			note = t('Could not send to {name}.', { name: target.name });
		}
		sendingTo = sendingTo.filter((x) => x !== target.id);
	}
	async function copyLink() {
		try {
			await navigator.clipboard.writeText(link);
			note = t('Link copied!');
		} catch {
			note = link; // nothing could copy it: show the link to copy by hand
		}
	}
	async function shareOut() {
		try {
			await navigator.share({ title, text: message });
			onsystemshare?.();
		} catch {
			// cancelled
		}
	}
</script>

<p><b>{title}</b></p>
<h3>{t('Send to')}</h3>
{#if list === null}
	<p class="muted" role="status">{t('Loading...')}</p>
{:else if targets.length === 0}
	<p class="muted" data-testid="share-none">{t('No conversations yet.')}</p>
{:else}
	<ul class="targets">
		{#each targets as target (target.id)}
			<li><button type="button" onclick={() => sendTo(target)} disabled={sendingTo.includes(target.id)} data-testid="share-target">{target.name}</button></li>
		{/each}
	</ul>
{/if}
<div class="row">
	{#if 'share' in navigator}<Button onclick={shareOut} data-testid="share-out">{t('Share to Other Apps')}</Button>{/if}
	<Button onclick={copyLink} data-testid="share-copy">{t('Copy Link')}</Button>
	<Button variant="quiet" onclick={onclose}>{t('Close')}</Button>
</div>
{#if note}<p role="status" data-testid="share-note">{note}</p>{/if}

<style>
	p,
	h3 {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		margin-block-start: var(--space-3);
	}
	.targets {
		display: grid;
		gap: var(--space-2);
		margin: 0 0 var(--space-3);
		padding: 0;
		list-style: none;
	}
	.targets button {
		inline-size: 100%;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		text-align: start;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
		cursor: pointer;
	}
</style>
