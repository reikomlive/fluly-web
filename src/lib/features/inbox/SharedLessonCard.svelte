<script lang="ts">
	// LessonPreviewCard: a lesson link inside a message becomes a card (title, type, level, language, View Lesson, Share).
	// The share button is ShareInInboxBottomSheet: send the link to one of the recent conversations, copy it, or hand it to another app.
	import { cardImage, toCard } from '$lib/domain/card';
	import { lessonShareLink, lessonShareText, shareTargets, type Conversation } from '$lib/domain/chat';
	import { parseLesson } from '$lib/domain/lesson';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';

	let { lessonId, conversations = [] }: { lessonId: string; conversations?: Conversation[] } = $props();
	const t = i18n.t;
	type Loaded = { title: string; type: string; difficulty: string; language: string; image: string | null } | 'missing' | 'failed' | null;
	let lesson = $state<Loaded>(null);
	let sharing = $state(false);
	let sendingTo = $state<string[]>([]);
	let note = $state('');

	$effect(() => {
		const id = lessonId;
		lesson = null;
		let off = false;
		void getBackend()
			.then((b) => b.getSharedLesson(id))
			.then((doc) => {
				if (off) return;
				if (!doc) return void (lesson = 'missing');
				const l = parseLesson(doc.data, doc.id);
				lesson = { title: l.title, type: l.type, difficulty: l.difficulty, language: l.language, image: cardImage(toCard(l, String(doc.data.userId ?? ''))) };
			})
			.catch(() => !off && (lesson = 'failed'));
		return () => (off = true);
	});

	const me = $derived(session.user?.uid ?? '');
	const blocked = $derived(Array.isArray(session.profile?.doc.blockedUsers) ? (session.profile!.doc.blockedUsers as string[]) : []);
	const targets = $derived(shareTargets(conversations, me, blocked));
	const link = $derived(lessonShareLink(lessonId));
	const title = $derived(typeof lesson === 'object' && lesson ? lesson.title : '');

	async function sendTo(target: (typeof targets)[number]) {
		if (sendingTo.includes(target.id)) return;
		sendingTo = [...sendingTo, target.id];
		note = '';
		try {
			const result = await (await getBackend()).sendChatMessage({ chatId: target.chatId, senderId: me, text: lessonShareText(title, lessonId), senderName: session.profile?.displayName || 'User', senderPhoto: session.user?.photoUrl ?? null, otherName: target.name, otherPhoto: target.photo });
			note = result === 'sent' ? t('Sent to {name}', { name: target.name }) : t('Could not send to {name}.', { name: target.name });
			if (result === 'sent') sharing = false;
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
			note = '';
		}
	}
	async function shareOut() {
		try {
			await navigator.share({ text: lessonShareText(title, lessonId) });
		} catch {
			// cancelled
		}
	}
</script>

<div class="lc" data-testid="shared-lesson">
	{#if lesson === null}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else if lesson === 'missing' || lesson === 'failed'}
		<p class="err" data-testid="shared-lesson-error">{lesson === 'missing' ? t('Lesson not found') : t('Failed to load')}</p>
	{:else}
		{#if lesson.image}<img src={lesson.image} alt="" width="160" height="90" loading="lazy" />{/if}
		<b data-testid="shared-lesson-title">{lesson.title}</b>
		<span class="chips">
			{#if lesson.type === 'video'}<span>{t('Video')}</span>{/if}
			{#if lesson.difficulty}<span>{lesson.difficulty}</span>{/if}
			{#if lesson.language}<span>{lesson.language.toUpperCase()}</span>{/if}
		</span>
		<span class="row">
			<a class="btn" href={`/lesson/${encodeURIComponent(lessonId)}`} data-testid="shared-lesson-open">{t('View Lesson')}</a>
			<Button variant="quiet" onclick={() => ((sharing = true), (note = ''))} data-testid="shared-lesson-share">{t('Share')}</Button>
		</span>
	{/if}
</div>

{#if sharing && typeof lesson === 'object' && lesson}
	<Modal title={t('Share')} onclose={() => (sharing = false)} testid="share-dialog">
		<p><b>{lesson.title}</b></p>
		<h3>{t('Send to')}</h3>
		{#if targets.length === 0}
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
			<Button variant="quiet" onclick={() => (sharing = false)}>{t('Close')}</Button>
		</div>
		{#if note}<p role="status" data-testid="share-note">{note}</p>{/if}
	</Modal>
{/if}

<style>
	.lc {
		display: grid;
		gap: var(--space-1);
		margin-block-start: var(--space-2);
		padding: var(--space-2);
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	img {
		inline-size: 100%;
		max-inline-size: 10rem;
		block-size: auto;
		border-radius: var(--radius);
	}
	p,
	h3 {
		margin: 0;
	}
	.muted {
		color: var(--c-muted);
	}
	.err {
		color: var(--c-error);
	}
	.chips,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		font-size: 0.8125rem;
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
