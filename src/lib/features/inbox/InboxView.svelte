<script lang="ts">
	// /inbox: conversations (InboxScreen) and the open private chat (PrivateChatScreen). ?chat=<id> opens one, ?with=<uid> starts or opens the chat
	// with that person. Listeners are scoped: the list while the inbox is open, the messages of the ONE open conversation (100, "Load earlier" adds 100).
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { chatId as makeChatId, extractLessonId, extractRoomId, followNewest, formatChatTime, nearBottom, otherParticipant, parseConversation, parseMessage, rowUnread, visibleConversations, type Conversation, type Message } from '$lib/domain/chat';
	import { isBlocked } from '$lib/domain/safety';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import SignInDialog from '../auth/SignInDialog.svelte';
	import NotificationTiles from '../notifications/NotificationTiles.svelte';
	import SafetyMenu from '../safety/SafetyMenu.svelte';
	import LiveStoriesBar from './LiveStoriesBar.svelte';
	import SharedLessonCard from './SharedLessonCard.svelte';
	import { translate } from '../vocab/translate';

	const t = i18n.t;
	const PAGE = 100;
	let conversations = $state.raw<Conversation[]>([]);
	let loaded = $state(false);
	let messages = $state.raw<Message[]>([]);
	let limit = $state(PAGE);
	let draft = $state('');
	let search = $state('');
	let sending = $state(false);
	let notice = $state('');
	let translations = $state<Record<string, string | null>>({});
	let signIn = $state(false);
	let listEl: HTMLElement | null = null;
	let msgsEl = $state<HTMLElement>();
	let atEnd = true;
	let scrolledFor = '';
	let lastSeen = '';
	let started = '';

	const me = $derived(session.user?.uid ?? '');
	const blocked = $derived(Array.isArray(session.profile?.doc.blockedUsers) ? (session.profile!.doc.blockedUsers as string[]) : []);
	const chat = $derived(page.url.searchParams.get('chat'));
	const withUser = $derived(page.url.searchParams.get('with'));
	const list = $derived(visibleConversations(conversations, me, blocked, search));
	const active = $derived(chat ? conversations.find((c) => c.id === chat) : undefined);
	const otherId = $derived(chat ? otherParticipant(chat, me) : '');
	const otherName = $derived(active?.participantData[otherId]?.name ?? (otherId ? t('Chat') : ''));
	const ordered = $derived([...messages].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()));
	const iBlockedThem = $derived(!!otherId && isBlocked(session.profile?.doc, otherId));
	const hasEarlier = $derived(messages.length >= limit);

	// the conversation list
	$effect(() => {
		if (!me) return;
		let stop = () => {};
		let off = false;
		void getBackend().then((b) => {
			if (off) return;
			stop = b.watchInbox(me, (docs) => {
				conversations = docs.map((d) => parseConversation(d.id, d.data));
				loaded = true;
			}, () => (loaded = true));
		});
		return () => {
			off = true;
			stop();
		};
	});

	// ?with=<uid>: open (or start) the conversation with that person
	$effect(() => {
		const other = withUser;
		if (!me || !other || other === me || started === other) return;
		started = other;
		void (async () => {
			const b = await getBackend();
			const [card] = await b.getPublicUsers([other]);
			const id = await b.startChat({ me, other, myName: session.profile?.displayName || 'User', otherName: card?.displayName || 'User', myPhoto: session.user?.photoUrl ?? null, otherPhoto: card?.photoUrl ?? null });
			await goto(`/inbox?chat=${encodeURIComponent(id)}`, { replaceState: true });
		})();
	});

	// the messages of the open conversation only
	$effect(() => {
		const id = chat;
		const n = limit;
		if (!me || !id) {
			messages = [];
			return;
		}
		let stop = () => {};
		let off = false;
		void getBackend().then((b) => {
			if (off) return;
			stop = b.watchMessages(id, n, (docs) => (messages = docs.map((d) => parseMessage(d.id, d.data))), () => (messages = []));
		});
		return () => {
			off = true;
			stop();
		};
	});
	$effect(() => {
		void chat;
		limit = PAGE;
		draft = '';
		notice = '';
		translations = {};
	});

	// The list opens at the newest message and follows new ones (reverse: true in Flutter): when it opens, after I send, and when
	// something arrives while I am already near the end. "Load earlier" adds older messages above and does not move the view.
	$effect(() => {
		const last = ordered.at(-1);
		const el = msgsEl;
		if (!el || !chat || !last) return;
		const key = `${chat}:${last.id}`;
		if (key === lastSeen) return;
		const opened = scrolledFor !== chat;
		lastSeen = key;
		scrolledFor = chat;
		if (followNewest({ opened, mine: last.senderId === me, near: atEnd })) {
			el.scrollTop = el.scrollHeight;
			atEnd = true;
		}
	});

	// mark as read when the conversation is open and something unread from the other person is there
	let marking = '';
	$effect(() => {
		const id = chat;
		if (!id || !me) return;
		const unreadIncoming = messages.some((m) => m.senderId !== me && !m.isRead) || (active ? rowUnread(active, me) > 0 : false);
		if (!unreadIncoming || marking === `${id}:${messages.length}`) return;
		marking = `${id}:${messages.length}`;
		void getBackend().then((b) => b.markChatAsRead(id, me));
	});

	async function send(e: SubmitEvent) {
		e.preventDefault();
		const text = draft.trim();
		if (!text || !chat || sending) return;
		sending = true;
		notice = '';
		try {
			const b = await getBackend();
			const [card] = await b.getPublicUsers([otherId]);
			const result = await b.sendChatMessage({ chatId: chat, senderId: me, text, senderName: session.profile?.displayName || 'User', senderPhoto: session.user?.photoUrl ?? null, otherName: card?.displayName || active?.participantData[otherId]?.name || 'User', otherPhoto: card?.photoUrl ?? null });
			if (result === 'blocked') notice = t('You cannot message this person.');
			else draft = '';
		} catch {
			notice = t('Your message could not be sent. Please try again.');
		}
		sending = false;
		await tick();
	}

	function onKey(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			(e.currentTarget as HTMLTextAreaElement).form?.requestSubmit();
		}
	}

	async function translateMessage(m: Message) {
		if (m.id in translations) {
			const { [m.id]: _, ...rest } = translations;
			translations = rest;
			return;
		}
		translations = { ...translations, [m.id]: null };
		const native = session.profile?.nativeLanguage || 'en';
		let out: string | null = null;
		for (const src of ['en', 'es', 'fr', 'de', 'ar']) {
			const r = await translate(m.text, src, native);
			if (r && r.toLowerCase().trim() !== m.text.toLowerCase().trim()) {
				out = r;
				break;
			}
		}
		translations = { ...translations, [m.id]: out ?? t('Could not translate message.') };
	}

	async function speak(m: Message) {
		const { Tts } = await import('$lib/features/playback/tts');
		await new Tts().speak(m.text, session.profile?.currentLanguage || 'en');
	}

	async function copy(m: Message) {
		try {
			await navigator.clipboard.writeText(m.text);
			notice = t('Message copied to clipboard');
		} catch {
			notice = '';
		}
	}
	const nameOf = (c: Conversation) => c.participantData[otherParticipant(c.id, me)]?.name ?? 'User';
	const photoOf = (c: Conversation) => c.participantData[otherParticipant(c.id, me)]?.photo ?? null;
	void listEl;
</script>

<section class="ib" aria-labelledby="ib-h" class:chatting={!!chat}>
	{#if session.status === 'guest'}
		<div class="guest">
			<span class="gi" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z" /></svg></span>
			<h1 id="ib-h">{t('Inbox')}</h1>
			<p class="muted" data-testid="ib-guest">{t('Please login to view inbox')}</p>
			<Button variant="primary" onclick={() => (signIn = true)} data-testid="ib-signin">{t('Sign in')}</Button>
		</div>
	{:else if session.status !== 'signed-in'}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else}
		<aside class="side" aria-label={t('Inbox')}>
			<h1 id="ib-h">{t('Inbox')}</h1>
			<label class="sr" for="ib-search">{t('Search messages...')}</label>
			<LiveStoriesBar />
			<input id="ib-search" type="search" bind:value={search} placeholder={t('Search messages...')} data-testid="ib-search" />
			<NotificationTiles uid={me} />
			{#if !loaded}
				<p class="muted" role="status">{t('Loading...')}</p>
			{:else if list.length === 0}
				<p class="muted" data-testid="ib-empty">{t('No conversations yet.')}</p>
			{/if}
			<ul class="convs" bind:this={listEl} data-testid="ib-list">
				{#each list as c (c.id)}
					{@const n = rowUnread(c, me)}
					<li>
						<a class="conv" class:on={c.id === chat} href={`/inbox?chat=${encodeURIComponent(c.id)}`} aria-current={c.id === chat ? 'page' : undefined} data-testid="ib-conv" data-unread={n > 0}>
							<span class="avatar">{#if photoOf(c)}<img src={photoOf(c)} alt="" width="44" height="44" loading="lazy" />{:else}{(nameOf(c)[0] ?? '?').toUpperCase()}{/if}</span>
							<span class="meta"><b>{nameOf(c)}</b><span class="preview">{c.lastSenderId === me ? `${t('You')}: ` : ''}{c.lastMessage}</span></span>
							<span class="when">{formatChatTime(c.lastMessageTime)}{#if n > 0}<span class="badge" data-testid="ib-badge" aria-label={t('Unread')}>{n}</span>{/if}</span>
						</a>
					</li>
				{/each}
			</ul>
		</aside>

		<div class="pane" data-testid="ib-pane">
			{#if !chat}
				<p class="muted center" data-testid="ib-select">{t('Select a conversation to start chatting')}</p>
			{:else}
				<header class="chead">
					<a class="back" href="/inbox" data-testid="ib-back">&larr; {t('Inbox')}</a>
					<a href={`/profile-details/${encodeURIComponent(otherId)}`} data-testid="ib-with"><b>{otherName}</b></a>
					<span class="end"><SafetyMenu userId={otherId} userName={otherName} /></span>
				</header>
				<div class="msgs" bind:this={msgsEl} onscroll={() => msgsEl && (atEnd = nearBottom(msgsEl.scrollHeight, msgsEl.scrollTop, msgsEl.clientHeight))} role="log" aria-live="polite" aria-label={t('Messages')} data-testid="ib-messages">
					{#if hasEarlier}<Button variant="quiet" onclick={() => (limit += PAGE)} data-testid="ib-earlier">{t('Load earlier messages')}</Button>{/if}
					{#each ordered as m (m.id)}
						<div class="msg" class:mine={m.senderId === me} data-testid="ib-msg">
							<p class="bubble">{m.text}</p>
							{#if extractLessonId(m.text)}<SharedLessonCard lessonId={extractLessonId(m.text) as string} {conversations} />{/if}
							{#if extractRoomId(m.text)}<a class="btn" href={`/r/${encodeURIComponent(extractRoomId(m.text) as string)}`} data-testid="ib-room-link">{t('Join room')}</a>{/if}
							{#if m.id in translations}<p class="tr" data-testid="ib-translation">{translations[m.id] ?? t('Loading...')}</p>{/if}
							<span class="tools">
								<span class="muted small">{formatChatTime(m.createdAt)}{#if m.senderId === me}{m.isRead ? ' ✓✓' : ' ✓'}{/if}</span>
								{#if m.senderId !== me}<button type="button" onclick={() => translateMessage(m)} data-testid="ib-translate">{t('Translate')}</button>{/if}
								<button type="button" onclick={() => speak(m)}>{t('Play audio')}</button>
								<button type="button" onclick={() => copy(m)}>{t('Copy')}</button>
							</span>
						</div>
					{/each}
				</div>
				{#if notice}<p role="status" class="note" data-testid="ib-notice">{notice}</p>{/if}
				{#if iBlockedThem}
					<p class="blocked" data-testid="ib-blocked">{t('You blocked this person. Unblock them from the menu above to send a message.')}</p>
				{:else}
				<form class="composer" onsubmit={send}>
					<label class="sr" for="ib-text">{t('Type a message...')}</label>
					<textarea id="ib-text" bind:value={draft} rows="1" placeholder={t('Type a message...')} onkeydown={onKey} maxlength="4000" data-testid="ib-text"></textarea>
					<Button type="submit" variant="primary" disabled={sending || draft.trim() === ''} data-testid="ib-send">{t('Send')}</Button>
				</form>
				{/if}
			{/if}
		</div>
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

<style>
	.ib {
		display: grid;
		grid-template-columns: minmax(16rem, 22rem) 1fr;
		gap: var(--space-4);
		max-inline-size: 64rem;
		margin-inline: auto;
		padding: var(--space-4);
		min-block-size: 70vh;
	}
	/* Guests: one centred card across the whole layout, instead of the button filling a chat column. */
	.guest {
		grid-column: 1 / -1;
		align-self: start;
		justify-self: center;
		display: grid;
		justify-items: center;
		gap: var(--space-3);
		inline-size: min(26rem, 100%);
		margin-block-start: var(--space-6);
		padding: var(--space-8) var(--space-6);
		text-align: center;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
	}
	.guest h1 {
		margin: 0;
		font-size: 1.5rem;
	}
	.guest p {
		margin: 0;
	}
	.guest :global(.btn) {
		margin-block-start: var(--space-2);
		min-inline-size: 10rem;
	}
	.gi {
		display: grid;
		place-items: center;
		inline-size: 3.25rem;
		block-size: 3.25rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
	}
	.gi svg {
		inline-size: 1.6rem;
		block-size: 1.6rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linejoin: round;
	}
	@media (max-width: 800px) {
		.ib {
			grid-template-columns: 1fr;
		}
		.ib.chatting .side {
			display: none;
		}
		.ib:not(.chatting) .pane {
			display: none;
		}
	}
	h1,
	p {
		margin: 0;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.muted {
		color: var(--c-muted);
	}
	.small {
		font-size: 0.75rem;
	}
	.center {
		align-self: center;
		text-align: center;
	}
	.side {
		display: grid;
		align-content: start;
		gap: var(--space-3);
	}
	input[type='search'],
	textarea {
		inline-size: 100%;
		min-block-size: 2.75rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.convs {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.conv {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-2) var(--space-3);
		color: inherit;
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.conv.on {
		border-color: var(--c-accent, #6d28d9);
		border-width: 2px;
	}
	.conv[data-unread='true'] .preview {
		font-weight: 800;
	}
	.avatar {
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		overflow: hidden;
		font-weight: 800;
		background: var(--c-border);
		border-radius: 50%;
	}
	.avatar img {
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
	.meta {
		display: grid;
		flex: 1;
		min-inline-size: 0;
	}
	.meta b,
	.preview {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.preview {
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.when {
		display: grid;
		justify-items: end;
		gap: var(--space-1);
		font-size: 0.75rem;
		color: var(--c-muted);
	}
	.badge {
		min-inline-size: 1.25rem;
		padding: 0 var(--space-1);
		text-align: center;
		font-weight: 800;
		color: #fff;
		background: var(--c-accent, #6d28d9);
		border-radius: 999px;
	}
	.pane {
		display: grid;
		grid-template-rows: auto 1fr auto auto;
		gap: var(--space-2);
		min-block-size: 0;
	}
	.chead {
		display: flex;
		gap: var(--space-3);
		align-items: center;
	}
	.back {
		color: inherit;
	}
	.end {
		margin-inline-start: auto;
	}
	.blocked {
		padding: var(--space-3) var(--space-4);
		color: var(--c-muted);
		text-align: center;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.msgs {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		max-block-size: 60vh;
		overflow-y: auto;
		padding: var(--space-2);
	}
	.msg {
		display: grid;
		gap: var(--space-1);
		max-inline-size: 80%;
		align-self: flex-start;
	}
	.msg.mine {
		align-self: flex-end;
	}
	.bubble {
		padding: var(--space-2) var(--space-3);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.mine .bubble {
		color: #fff;
		background: var(--c-accent, #6d28d9);
		border-color: transparent;
	}
	.tr {
		font-style: italic;
		color: var(--c-muted);
	}
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.tools button {
		min-block-size: 2rem;
		padding: 0 var(--space-2);
		font: inherit;
		font-size: 0.75rem;
		color: var(--c-muted);
		background: none;
		border: 0;
		text-decoration: underline;
		cursor: pointer;
	}
	.composer {
		display: flex;
		gap: var(--space-2);
		align-items: end;
	}
	.note {
		padding: var(--space-2) var(--space-3);
		background: var(--c-surface);
		border-radius: var(--radius);
	}
</style>
