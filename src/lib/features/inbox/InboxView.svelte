<script lang="ts">
	// /inbox: conversations (InboxScreen) and the open private chat (PrivateChatScreen). ?chat=<id> opens one, ?with=<uid> starts or opens the chat
	// with that person. Listeners are scoped: the list while the inbox is open, the messages of the ONE open conversation (100, "Load earlier" adds 100).
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import { chatId as makeChatId, extractLessonId, extractRoomId, followNewest, formatChatTime, nearBottom, otherParticipant, parseConversation, parseMessage, rowUnread, visibleConversations, type Conversation, type Message } from '$lib/domain/chat';
	import { isBlocked } from '$lib/domain/safety';
	import type { PartnerSeeker } from '$lib/domain/people';
	import { getBackend } from '$lib/firebase/backend';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Avatar from '$lib/ui/Avatar.svelte';
	import Icon from '$lib/ui/Icon.svelte';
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
	let Recommended = $state.raw<typeof import('./RecommendedPartners.svelte').default | null>(null);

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
	const seeker = $derived<PartnerSeeker>({ uid: me, currentLanguage: session.profile?.currentLanguage ?? '', topics: session.profile?.topics ?? [], blockedUsers: blocked });
	const chatUserIds = $derived(new Set(list.flatMap((c) => c.participants).filter((id) => id !== me)));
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

	// The practice partner suggestions load after the list is on screen, so the inbox's first render does not wait for them.
	$effect(() => {
		if (!loaded || !me || Recommended) return;
		void import('./RecommendedPartners.svelte').then((m) => (Recommended = m.default));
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
			else {
				draft = '';
				document.getElementById('ib-text')?.style.removeProperty('height');
			}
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
	// Some chats saved the sender's own photo as the other person's (InboxScreen's photoNeedsRefresh): when both photos are the
	// same, the other person's photo comes from their public profile instead.
	let profilePhotos = $state<Record<string, string | null>>({});
	const requested = new Set<string>();
	const wrongPhoto = (c: Conversation, other: string) => {
		const theirs = c.participantData[other]?.photo;
		return !!theirs && theirs === c.participantData[me]?.photo;
	};
	$effect(() => {
		const ids = conversations.map((c) => otherParticipant(c.id, me)).filter((o, i) => o && wrongPhoto(conversations[i], o) && !requested.has(o));
		if (ids.length === 0) return;
		ids.forEach((o) => requested.add(o));
		void (async () => {
			const b = await getBackend();
			const found: Record<string, string | null> = {};
			for (let i = 0; i < ids.length; i += 10) {
				const cards = await b.getPublicUsers(ids.slice(i, i + 10)).catch(() => []);
				for (const card of cards) found[card.id] = card.photoUrl ?? null;
			}
			for (const o of ids) if (!(o in found)) found[o] = null;
			profilePhotos = { ...profilePhotos, ...found };
		})();
	});
	const photoFor = (c: Conversation | undefined, other: string): string | null => {
		if (!c) return null;
		if (!wrongPhoto(c, other)) return c.participantData[other]?.photo ?? null;
		return profilePhotos[other] ?? null;
	};
	const photoOf = (c: Conversation) => photoFor(c, otherParticipant(c.id, me));
	void listEl;

	const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
	function dayLabel(d: Date): string {
		const now = new Date();
		const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
		const rel = new Intl.RelativeTimeFormat(document.documentElement.lang || undefined, { numeric: 'auto' });
		if (sameDay(d, now)) return rel.format(0, 'day');
		if (sameDay(d, yesterday)) return rel.format(-1, 'day');
		return d.toLocaleDateString(document.documentElement.lang || undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
	}
	const timeOf = (d: Date) => d.toLocaleTimeString(document.documentElement.lang || undefined, { hour: 'numeric', minute: '2-digit' });
	/** The message box grows with its text, up to its max height. */
	function grow(e: Event) {
		const el = e.currentTarget as HTMLTextAreaElement;
		el.style.height = 'auto';
		el.style.height = `${el.scrollHeight}px`;
	}
</script>

<section class="ib" aria-labelledby="ib-h" class:chatting={!!chat} class:guest-mode={session.status === 'guest'}>
	{#if session.status === 'guest'}
		<div class="guest">
			<span class="gi"><Icon name="chat" size={26} /></span>
			<h1 id="ib-h">{t('Inbox')}</h1>
			<p class="muted" data-testid="ib-guest">{t('Please login to view inbox')}</p>
			<Button variant="primary" onclick={() => (signIn = true)} data-testid="ib-signin">{t('Sign in')}</Button>
		</div>
	{:else if session.status !== 'signed-in'}
		<div class="side"><div class="side-head"><h1 id="ib-h">{t('Inbox')}</h1></div>{@render convSkeleton()}</div>
		<div class="pane"></div>
	{:else}
		<aside class="side" aria-label={t('Inbox')}>
			<div class="side-head">
				<div class="title-row">
					<h1 id="ib-h">{t('Inbox')}</h1>
					<a class="find" href="/people" aria-label={t('Find people')} title={t('Find people')} data-testid="ib-people"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6" /></svg></a>
				</div>
				<div class="search">
					<Icon name="search" size={18} />
					<label class="sr" for="ib-search">{t('Search messages...')}</label>
					<input id="ib-search" type="search" bind:value={search} placeholder={t('Search messages...')} data-testid="ib-search" />
				</div>
			</div>
			<div class="side-scroll">
				<LiveStoriesBar />
				<NotificationTiles uid={me} />
				{#if !loaded}
					{@render convSkeleton()}
				{:else if list.length === 0}
					<div class="side-empty"><span class="gi small-gi"><Icon name="chat" size={20} /></span><p class="muted" data-testid="ib-empty">{t('No conversations yet.')}</p></div>
				{/if}
				<ul class="convs" bind:this={listEl} data-testid="ib-list">
					{#each list as c (c.id)}
						{@const n = rowUnread(c, me)}
						<li>
							<a class="conv" class:on={c.id === chat} href={`/inbox?chat=${encodeURIComponent(c.id)}`} aria-current={c.id === chat ? 'page' : undefined} data-testid="ib-conv" data-unread={n > 0}>
								<Avatar name={nameOf(c)} src={photoOf(c)} size={48} />
								<span class="meta">
									<span class="top"><b>{nameOf(c)}</b><span class="when">{formatChatTime(c.lastMessageTime)}</span></span>
									<span class="bottom"><span class="preview">{c.lastSenderId === me ? `${t('You')}: ` : ''}{c.lastMessage}</span>{#if n > 0}<span class="badge" data-testid="ib-badge" aria-label={t('Unread')}>{n}</span>{/if}</span>
								</span>
							</a>
						</li>
					{/each}
				</ul>
				{#if loaded && !search.trim() && Recommended}<Recommended {seeker} doc={session.profile?.doc ?? {}} {chatUserIds} />{/if}
			</div>
		</aside>

		<div class="pane" data-testid="ib-pane">
			{#if !chat}
				<div class="select">
					<span class="gi big-gi"><Icon name="chat" size={34} /></span>
					<p class="muted" data-testid="ib-select">{t('Select a conversation to start chatting')}</p>
				</div>
			{:else}
				<header class="chead">
					<a class="back" href="/inbox" aria-label={t('Inbox')} title={t('Inbox')} data-testid="ib-back"><Icon name="back" size={20} flip /></a>
					<span class="with"><Avatar name={otherName} src={photoFor(active, otherId)} size={40} /><a href={`/profile-details/${encodeURIComponent(otherId)}`} data-testid="ib-with"><b>{otherName}</b></a></span>
					<span class="end"><SafetyMenu userId={otherId} userName={otherName} /></span>
				</header>
				<div class="msgs" bind:this={msgsEl} onscroll={() => msgsEl && (atEnd = nearBottom(msgsEl.scrollHeight, msgsEl.scrollTop, msgsEl.clientHeight))} role="log" aria-live="polite" aria-label={t('Messages')} data-testid="ib-messages">
					{#if hasEarlier}<div class="earlier"><Button variant="quiet" class="sm" onclick={() => (limit += PAGE)} data-testid="ib-earlier">{t('Load earlier messages')}</Button></div>{/if}
					{#each ordered as m, i (m.id)}
						{@const prev = ordered[i - 1]}
						{@const next = ordered[i + 1]}
						{@const day = dayLabel(m.createdAt)}
						{@const newDay = !prev || dayLabel(prev.createdAt) !== day}
						{#if newDay}<p class="day"><span>{day}</span></p>{/if}
						<div class="msg" class:mine={m.senderId === me} class:first={newDay || prev?.senderId !== m.senderId} class:last={!next || next.senderId !== m.senderId || dayLabel(next.createdAt) !== day} data-testid="ib-msg">
							<p class="bubble">{m.text}</p>
							{#if extractLessonId(m.text)}<SharedLessonCard lessonId={extractLessonId(m.text) as string} {conversations} />{/if}
							{#if extractRoomId(m.text)}<a class="join" href={`/r/${encodeURIComponent(extractRoomId(m.text) as string)}`} data-testid="ib-room-link"><Icon name="play" size={14} />{t('Join room')}</a>{/if}
							{#if m.id in translations}<p class="tr" data-testid="ib-translation">{translations[m.id] ?? t('Loading...')}</p>{/if}
							<span class="time">{timeOf(m.createdAt)}{#if m.senderId === me}<span class="ticks" class:read={m.isRead}>{m.isRead ? '✓✓' : '✓'}</span>{/if}</span>
							<span class="tools">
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
						<a class="golive" href="/speak?create=1" aria-label={t('Go Live')} title={t('Go Live')} data-testid="ib-golive"><Icon name="mic" size={20} /></a>
						<label class="sr" for="ib-text">{t('Type a message...')}</label>
						<textarea id="ib-text" bind:value={draft} rows="1" placeholder={t('Type a message...')} onkeydown={onKey} oninput={grow} maxlength="4000" data-testid="ib-text"></textarea>
						<button type="submit" class="send" aria-label={t('Send')} title={t('Send')} disabled={sending || draft.trim() === ''} data-testid="ib-send"><Icon name="send" size={20} /></button>
					</form>
				{/if}
			{/if}
		</div>
	{/if}
</section>
{#if signIn}<SignInDialog onclose={() => (signIn = false)} />{/if}

{#snippet convSkeleton()}
	<div class="sk-rows" role="status" aria-busy="true">
		<span class="sr">{t('Loading...')}</span>
		{#each { length: 6 } as _, i (i)}
			<div class="sk-row" aria-hidden="true" style:--d={`${i * 90}ms`}>
				<span class="sk sk-av"></span>
				<span class="sk-lines"><span class="sk sk-l1"></span><span class="sk sk-l2"></span></span>
			</div>
		{/each}
	</div>
{/snippet}

<style>
	.ib {
		--ib-h: calc(100dvh - 4.25rem - 2rem);
		display: grid;
		grid-template-columns: minmax(18rem, 22rem) 1fr;
		block-size: var(--ib-h);
		min-block-size: 30rem;
		max-inline-size: 72rem;
		margin: var(--space-4) auto;
		overflow: hidden;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-xl, 1.25rem);
		box-shadow: var(--c-shadow);
	}
	.ib.guest-mode {
		display: block;
		block-size: auto;
		min-block-size: 0;
		overflow: visible;
		background: none;
		border: 0;
		box-shadow: none;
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

	/* guests */
	.guest {
		display: grid;
		justify-items: center;
		gap: var(--space-3);
		inline-size: min(26rem, 100%);
		margin: var(--space-6) auto 0;
		padding: var(--space-8) var(--space-6);
		text-align: center;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius-lg);
		box-shadow: var(--c-shadow);
	}
	.guest h1 {
		font-size: 1.5rem;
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
	.small-gi {
		inline-size: 2.75rem;
		block-size: 2.75rem;
	}
	.big-gi {
		inline-size: 4.5rem;
		block-size: 4.5rem;
	}

	/* conversation list */
	.side {
		display: flex;
		flex-direction: column;
		min-block-size: 0;
		background: var(--c-surface);
		border-inline-end: 1px solid var(--c-border);
	}
	.side-head {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-4) var(--space-4) var(--space-3);
	}
	.title-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.find {
		display: grid;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		color: var(--c-accent);
		border-radius: 50%;
	}
	.find:hover {
		background: var(--c-accent-soft);
	}
	.find:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}
	.side-head h1 {
		font-size: 1.5rem;
		letter-spacing: -0.01em;
	}
	.search {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		padding: 0 var(--space-3);
		color: var(--c-muted);
		background: var(--c-surface-subtle);
		border: 1px solid transparent;
		border-radius: 999px;
		transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out);
	}
	.search:focus-within {
		border-color: var(--c-accent);
		box-shadow: 0 0 0 3px var(--c-accent-soft);
	}
	.search input {
		flex: 1;
		min-inline-size: 0;
		min-block-size: 2.5rem;
		padding: 0;
		font: inherit;
		color: var(--c-text);
		background: transparent;
		border: 0;
		outline: none;
	}
	.side-scroll {
		display: grid;
		flex: 1;
		align-content: start;
		gap: var(--space-3);
		padding: 0 var(--space-2) var(--space-3);
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	.side-scroll > :global(*:not(.convs):not(.sk-rows):not(.side-empty)) {
		margin-inline: var(--space-2);
	}
	.side-empty {
		display: grid;
		justify-items: center;
		gap: var(--space-2);
		padding: var(--space-6) var(--space-3);
		text-align: center;
	}
	.convs {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.conv {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: 0.6rem var(--space-3);
		color: inherit;
		text-decoration: none;
		border-radius: var(--radius-lg);
		transition: background var(--duration-fast) var(--ease-out);
	}
	.conv:hover {
		background: var(--c-surface-subtle);
	}
	.conv.on {
		background: var(--c-accent-soft);
	}
	.conv:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: -2px;
	}
	.meta {
		display: grid;
		flex: 1;
		gap: 0.15rem;
		min-inline-size: 0;
	}
	.top,
	.bottom {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		justify-content: space-between;
		min-inline-size: 0;
	}
	.top b,
	.preview {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.preview {
		color: var(--c-muted);
		font-size: 0.875rem;
	}
	.conv[data-unread='true'] .preview {
		font-weight: 700;
		color: var(--c-text);
	}
	.when {
		flex: none;
		font-size: 0.75rem;
		color: var(--c-muted);
	}
	.conv[data-unread='true'] .when {
		font-weight: 700;
		color: var(--c-accent);
	}
	.badge {
		flex: none;
		min-inline-size: 1.35rem;
		padding: 0.05rem 0.4rem;
		font-size: 0.75rem;
		font-weight: 800;
		text-align: center;
		color: var(--c-accent-text);
		background: var(--c-accent);
		border-radius: 999px;
	}

	/* the chat */
	.pane {
		display: flex;
		flex-direction: column;
		min-block-size: 0;
		min-inline-size: 0;
		background:
			radial-gradient(circle at 20% 10%, var(--c-accent-soft), transparent 40%),
			var(--c-surface-subtle);
	}
	.select {
		display: grid;
		flex: 1;
		place-content: center;
		justify-items: center;
		gap: var(--space-3);
		padding: var(--space-6);
		text-align: center;
	}
	.chead {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: var(--space-3) var(--space-4);
		background: var(--c-surface);
		border-block-end: 1px solid var(--c-border);
	}
	.back {
		display: none;
		place-items: center;
		inline-size: 2.5rem;
		block-size: 2.5rem;
		color: var(--c-text);
		border-radius: 50%;
	}
	.back:hover {
		background: var(--c-surface-subtle);
	}
	.with {
		display: inline-flex;
		gap: var(--space-3);
		align-items: center;
		min-inline-size: 0;
	}
	.with a {
		overflow: hidden;
		font-size: 1.05rem;
		color: inherit;
		text-decoration: none;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.with a:hover {
		color: var(--c-accent);
	}
	.end {
		margin-inline-start: auto;
	}
	.msgs {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 2px;
		min-block-size: 0;
		padding: var(--space-4) var(--space-4) var(--space-3);
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	.earlier {
		display: flex;
		justify-content: center;
		margin-block-end: var(--space-2);
	}
	.day {
		display: flex;
		justify-content: center;
		margin-block: var(--space-3) var(--space-2);
	}
	.day span::first-letter {
		text-transform: uppercase;
	}
	.day span {
		display: inline-block;
		padding: 0.2rem 0.75rem;
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--c-muted);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 999px;
	}
	.msg {
		display: grid;
		justify-items: start;
		gap: 0.2rem;
		max-inline-size: min(75%, 34rem);
		align-self: flex-start;
		animation: msg-in 200ms var(--ease-out) both;
	}
	.msg.first {
		margin-block-start: var(--space-2);
	}
	.msg.mine {
		justify-items: end;
		align-self: flex-end;
	}
	.bubble {
		padding: 0.55rem 0.9rem;
		line-height: 1.45;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		color: var(--c-text);
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 1.1rem;
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.04);
	}
	.msg:not(.first) .bubble {
		border-start-start-radius: 0.35rem;
	}
	.msg:not(.last) .bubble {
		border-end-start-radius: 0.35rem;
	}
	.msg.last .bubble {
		border-end-start-radius: 0.3rem;
	}
	.mine .bubble {
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border-color: transparent;
		border-radius: 1.1rem;
	}
	.mine:not(.first) .bubble {
		border-start-end-radius: 0.35rem;
	}
	.mine:not(.last) .bubble {
		border-end-end-radius: 0.35rem;
	}
	.mine.last .bubble {
		border-end-end-radius: 0.3rem;
	}
	.join {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
		padding: 0.4rem 0.85rem;
		font-size: 0.85rem;
		font-weight: 700;
		color: var(--c-accent);
		text-decoration: none;
		background: var(--c-surface);
		border: 1px solid var(--c-accent);
		border-radius: 999px;
	}
	.tr {
		padding: 0.4rem 0.75rem;
		font-size: 0.9rem;
		font-style: italic;
		color: var(--c-muted);
		background: var(--c-surface);
		border-inline-start: 3px solid var(--c-accent);
		border-radius: 0.5rem;
	}
	.msg {
		position: relative;
	}
	.time {
		display: none;
		gap: 0.25rem;
		padding-inline: 0.3rem;
		font-size: 0.7rem;
		color: var(--c-muted);
	}
	.msg.last .time,
	.msg:hover .time,
	.msg:focus-within .time {
		display: inline-flex;
	}
	/* translate, listen and copy float beside the bubble on hover, so showing them moves nothing */
	.tools {
		position: absolute;
		inset-block-start: 0.25rem;
		inset-inline-start: calc(100% + 0.4rem);
		display: flex;
		gap: 0.2rem;
		padding: 0.2rem;
		white-space: nowrap;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: 999px;
		box-shadow: var(--c-shadow);
		opacity: 0;
		transition: opacity var(--duration-fast) var(--ease-out);
	}
	.mine .tools {
		inset-inline: auto calc(100% + 0.4rem);
	}
	.msg:hover .tools,
	.msg:focus-within .tools {
		opacity: 1;
	}
	@media (hover: none), (max-width: 800px) {
		.tools {
			position: static;
			padding: 0;
			background: none;
			border: 0;
			box-shadow: none;
			opacity: 1;
		}
		.msg:not(.last) .tools {
			display: none;
		}
	}
	.ticks.read {
		color: var(--c-accent);
	}
	.tools button {
		min-block-size: 1.75rem;
		padding: 0 0.6rem;
		font: inherit;
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--c-muted);
		background: var(--c-surface);
		border: 1px solid transparent;
		border-radius: 999px;
		cursor: pointer;
	}
	.tools button:hover {
		color: var(--c-accent);
		border-color: var(--c-accent);
	}
	.note {
		margin: 0 var(--space-4) var(--space-2);
		padding: var(--space-2) var(--space-3);
		font-size: 0.9rem;
		font-weight: 600;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.blocked {
		margin: var(--space-3) var(--space-4);
		padding: var(--space-3) var(--space-4);
		color: var(--c-muted);
		text-align: center;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.composer {
		display: flex;
		gap: var(--space-2);
		align-items: flex-end;
		padding: var(--space-3) var(--space-4);
		background: var(--c-surface);
		border-block-start: 1px solid var(--c-border);
	}
	.composer textarea {
		flex: 1;
		min-block-size: 2.75rem;
		max-block-size: 9rem;
		padding: 0.65rem 1rem;
		font: inherit;
		line-height: 1.4;
		color: inherit;
		background: var(--c-surface-subtle);
		border: 1px solid transparent;
		border-radius: 1.4rem;
		resize: none;
		transition: border-color var(--duration-fast) var(--ease-out), box-shadow var(--duration-fast) var(--ease-out);
	}
	.composer textarea:focus {
		border-color: var(--c-accent);
		outline: none;
		box-shadow: 0 0 0 3px var(--c-accent-soft);
	}
	.golive {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		color: var(--c-accent);
		background: var(--c-accent-soft);
		border-radius: 50%;
		text-decoration: none;
	}
	.golive:focus-visible {
		outline: 3px solid var(--c-focus);
		outline-offset: 2px;
	}
	.send {
		display: grid;
		flex: none;
		place-items: center;
		inline-size: 2.75rem;
		block-size: 2.75rem;
		padding: 0;
		color: var(--c-accent-text);
		background: var(--c-accent-grad, var(--c-accent));
		border: 0;
		border-radius: 50%;
		box-shadow: var(--c-glow);
		cursor: pointer;
		transition: transform var(--duration-fast) var(--ease-out), opacity var(--duration-fast) var(--ease-out);
	}
	.send:hover:not([disabled]) {
		transform: scale(1.06);
	}
	.send[disabled] {
		opacity: 0.4;
		box-shadow: none;
		cursor: not-allowed;
	}
	.send:focus-visible,
	.back:focus-visible,
	.tools button:focus-visible {
		outline: 2px solid var(--c-focus);
		outline-offset: 2px;
	}

	/* loading rows */
	.sk-rows {
		display: grid;
		gap: var(--space-2);
		padding: var(--space-2) var(--space-3);
	}
	.sk-row {
		display: flex;
		gap: var(--space-3);
		align-items: center;
		padding: 0.4rem 0;
	}
	.sk-lines {
		display: grid;
		flex: 1;
		gap: 0.45rem;
	}
	.sk {
		position: relative;
		display: block;
		overflow: hidden;
		background: var(--c-surface-subtle);
		border-radius: 0.4rem;
	}
	.sk::after {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--c-surface) 70%, transparent), transparent);
		transform: translateX(-100%);
		animation: sk-shine 1.4s ease-in-out infinite;
		animation-delay: var(--d);
	}
	.sk-av {
		flex: none;
		inline-size: 3rem;
		block-size: 3rem;
		border-radius: 50%;
	}
	.sk-l1 {
		inline-size: 55%;
		block-size: 0.8rem;
	}
	.sk-l2 {
		inline-size: 85%;
		block-size: 0.7rem;
	}
	@keyframes sk-shine {
		to {
			transform: translateX(100%);
		}
	}
	@keyframes msg-in {
		from {
			opacity: 0;
			transform: translateY(4px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sk::after,
		.msg {
			animation: none;
		}
	}

	/* phones: one column, the list or the open chat */
	@media (max-width: 800px) {
		.ib {
			--ib-h: calc(100dvh - 4.25rem - var(--bar-height, 3.75rem));
			grid-template-columns: 1fr;
			margin: 0;
			border: 0;
			border-radius: 0;
			box-shadow: none;
		}
		.ib.chatting .side {
			display: none;
		}
		.ib:not(.chatting) .pane {
			display: none;
		}
		.side {
			border: 0;
		}
		.back {
			display: grid;
		}
		.chead {
			padding: var(--space-2) var(--space-3);
		}
		.msgs {
			padding-inline: var(--space-3);
		}
		.msg {
			max-inline-size: 85%;
		}
		.composer {
			padding: var(--space-2) var(--space-3);
		}
	}
</style>
