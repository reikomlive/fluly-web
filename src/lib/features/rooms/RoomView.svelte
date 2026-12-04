<script lang="ts">
	// /speak/room/:roomId: the lobby (details, password, ban and block handling) and the live room: the video grid (MorphingRoomCard),
	// the whiteboard and shared YouTube features, the settings menu (RoomMenuSheet), participant options, host tools, requests and chat.
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { roomShareLink, roomShareText } from '$lib/domain/chat';
	import { joinCheck, liveStats, needsPassword, ROOM_REPORT_REASONS, youtubeLinkProblem, type RoomReportReason } from '$lib/domain/rooms';
	import { i18n } from '$lib/state/i18n.svelte';
	import { session } from '$lib/state/session.svelte';
	import { activeCall } from '$lib/state/active-call.svelte';
	import Button from '$lib/ui/Button.svelte';
	import Modal from '$lib/ui/Modal.svelte';
	import { RoomSession } from './room-session.svelte';
	import type { LiveParticipant } from './transport';
	import LessonShareBody from '../inbox/LessonShareBody.svelte';
	import LeaveConfirm from './LeaveConfirm.svelte';
	import RoomYouTube from './RoomYouTube.svelte';
	import Whiteboard from './Whiteboard.svelte';

	let { roomId }: { roomId: string } = $props();
	const t = i18n.t;
	// The call outlives this page (Flutter's RoomGlobalManager): coming back to the room reattaches to the live session instead of connecting again.
	const held = activeCall.session;
	// (another room's call that is still connected goes on in the mini player until this room is joined)
	if (held && held.roomId === roomId && held.phase === 'ended') {
		held.close();
		activeCall.session = null;
	}
	const reattached = !!held && held.roomId === roomId && held.phase === 'live';
	const rs = reattached && held ? held : new RoomSession(roomId);
	let typed = $state('');
	// "Support Live Chat": shown each time a join fails because the call server is at capacity; Close returns focus to Join (the dialog is unmounted by {#if})
	let limitOpen = $state(false);
	$effect(() => {
		if (rs.problem === 'limit') limitOpen = true;
	});
	function closeLimit() {
		limitOpen = false;
		queueMicrotask(() => document.querySelector<HTMLElement>('[data-testid="rv-join"]')?.focus());
	}
	let text = $state('');
	// Desktop (MorphingRoomCard: a 400 px chat beside the video above 900 px; the web has the Learn sidebar too, hence 1100 px): the chat sits beside the
	// video and a toggle in the bar hides it, with a badge for what arrived meanwhile. Phones keep the chat below the people list.
	let wide = $state(false);
	let chatOpen = $state(true);
	let readCount = $state(0);
	onMount(() => {
		const mq = matchMedia('(min-width: 1100px)');
		wide = mq.matches;
		const on = (e: MediaQueryListEvent) => (wide = e.matches);
		mq.addEventListener('change', on);
		return () => mq.removeEventListener('change', on);
	});
	let confirmKick = $state<string | null>(null);
	let confirmLeave = $state(false);
	let notice = $state('');
	let menu = $state(false);
	/** The invitation sheet: one tap sends the room link to a recent chat (ShareBottomSheet), plus Copy Link and the system share. */
	let inviting = $state(false);
	let inviteModal = $state<Modal>();
	function closeInvite() {
		inviting = false;
		queueMicrotask(() => document.querySelector<HTMLElement>('[data-testid="rv-menu"]')?.focus()); // the Settings menu that opened it is gone
	}
	let requests = $state(false);
	let edit = $state<{ title: string; description: string } | null>(null);
	let ytInput = $state<{ url: string; error: string } | null>(null);
	let selected = $state<LiveParticipant | null>(null);
	let fullScreen = $state<string | null>(null);
	/** UserManagementSheetStack: 'mutes' ("Manage Audio") or 'bans' ("Ban Users"). */
	let manage = $state<'mutes' | 'bans' | null>(null);
	let reporting = $state<{ reason: RoomReportReason; description: string; sending: boolean } | null>(null);
	let stats = $state(false);
	let now = $state(Date.now());
	/** isLocalTileView: show the tiles while a feature is on, for me only. */
	let tiles = $state(false);
	/** The spotlight I closed (it opens again when the host spotlights someone else). */
	let dismissedSpot = $state<string | null>(null);
	const room = $derived(rs.room);
	const showChat = $derived(!wide || chatOpen);
	$effect(() => {
		if (showChat) readCount = rs.messages.length;
	});
	/** Messages from others that arrived while the side chat was hidden. */
	const unread = $derived(wide && !chatOpen ? rs.messages.slice(readCount).filter((m) => m.senderId !== rs.me).length : 0);

	onMount(() => {
		if (!reattached) void rs.open();
	});
	// A live call stays connected when the person navigates away (the mini player takes it over); anything else is closed.
	onDestroy(() => {
		if (rs.phase !== 'live') rs.close();
	});
	$effect(() => {
		if (rs.phase === 'live') activeCall.session = rs;
		else if (rs.phase === 'ended' && activeCall.session === rs) activeCall.session = null;
	});
	/** Joining a room ends the call of another room that is still connected. */
	function joinNow() {
		const other = activeCall.session;
		if (other && other !== rs) {
			activeCall.session = null;
			other.close();
		}
		return rs.join(typed);
	}

	const full = $derived(!!room && rs.me !== '' && joinCheck(room, rs.me) === 'full');
	const roster = $derived(
		(room?.members ?? []).map((m) => ({ ...m, live: rs.participants.find((p) => p.identity === m.uid || (p.local && m.uid === rs.me)) }))
	);
	const feature = $derived(rs.feature);
	const showFeature = $derived(feature !== 'none' && !tiles);
	const spot = $derived(rs.spotlight && rs.room?.spotlightedUserId !== dismissedSpot ? rs.spotlight : null);
	const big = $derived(fullScreen ? (rs.participants.find((p) => rs.uidOf(p) === fullScreen) ?? null) : spot);
	const memberName = (uid: string) => room?.members.find((m) => m.uid === uid)?.displayName || t('Unknown User');
	$effect(() => {
		// a new feature shows the feature again (syncFromFirestore resets the local tile view)
		void feature;
		tiles = false;
	});
	$effect(() => {
		if (rs.actionFailed) notice = t('That did not work. Please try again.');
	});

	/** A tile's <video>: attached to the participant's best track, again whenever that track changes. */
	function video(el: HTMLVideoElement, p: LiveParticipant) {
		let detach = rs.attachVideo(p, el);
		let sid = p.video;
		return {
			update(q: LiveParticipant) {
				if (q.video === sid && q.identity === p.identity) return;
				detach();
				p = q;
				sid = q.video;
				detach = rs.attachVideo(q, el);
			},
			destroy: () => detach()
		};
	}

	$effect(() => {
		if (!stats) return;
		now = Date.now();
		const id = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(id);
	});
	const live = $derived(liveStats({ memberCount: room?.memberCount ?? 0, inCall: rs.participants.length, messages: rs.messages.length, joinedAt: rs.joinedAt, spokenSeconds: stats ? rs.spokenSoFar(now) : 0, now }));
	const guests = $derived((room?.members ?? []).filter((m) => m.uid !== rs.me));
	const liveOf = (uid: string) => rs.participants.find((p) => !p.local && p.identity === uid);
	const reasonLabel = (r: RoomReportReason) => (r === 'Spam' ? t('Spam') : r === 'Abusive Language' ? t('Abusive Language') : r === 'Inappropriate Content' ? t('Inappropriate Content') : t('Other'));
	const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
	async function sendReport(e: SubmitEvent) {
		e.preventDefault();
		if (!reporting || reporting.sending) return;
		reporting.sending = true;
		const ok = await rs.report(reporting.reason, reporting.description);
		reporting = null;
		notice = ok ? t('Thank you. The report was sent.') : t('That did not work. Please try again.');
	}

	async function submitChat(e: SubmitEvent) {
		e.preventDefault();
		const v = text;
		text = '';
		await rs.send(v);
	}
	async function doKick() {
		const uid = confirmKick;
		confirmKick = null;
		if (!uid) return;
		try {
			const cut = await rs.kick(uid);
			notice = cut ? t('Person removed.') : t('Person banned. The call server could not remove them from the call.');
		} catch {
			notice = t('Could not remove this person.');
		}
	}
	async function saveEdit(e: SubmitEvent) {
		e.preventDefault();
		if (!edit) return;
		if (!edit.title.trim()) return void (notice = t('Please enter a topic.'));
		const ok = await rs.rename(edit.title, edit.description);
		if (ok) edit = null;
	}
	async function submitYoutube(e: SubmitEvent) {
		e.preventDefault();
		if (!ytInput) return;
		const problem = youtubeLinkProblem(ytInput.url);
		if (problem) return void (ytInput.error = problem === 'empty' ? t('Please paste a link') : t('Not a valid YouTube link'));
		const url = ytInput.url.trim();
		ytInput = null;
		if (rs.isHost) await rs.playYoutube(url);
		else if (await rs.requestYoutube(url)) notice = t('Request sent.');
	}
	function openYoutube() {
		menu = false;
		if (!rs.isHost && rs.hasYoutubeRequest) return void rs.cancelYoutubeRequest();
		ytInput = { url: '', error: '' };
	}
	const label = (p: LiveParticipant) => rs.nameOf(p) + (p.local ? ` (${t('You')})` : '');
</script>

{#snippet tile(p: LiveParticipant, large = false)}
	<div class="tile" class:large class:speaking={!large && p.speaking} data-testid="rv-tile" data-identity={p.identity} data-video={p.video ?? ''}>
		{#if p.video}
			<!-- svelte-ignore a11y_media_has_caption -->
			<video use:video={p} autoplay playsinline muted={p.local} class:contain={large}></video>
		{:else}
			<span class="avatar" aria-hidden="true">{rs.nameOf(p).slice(0, 1).toUpperCase()}</span>
		{/if}
		<span class="name">{label(p)}{#if !p.micOn}<span class="sr">, {t('Muted')}</span> 🔇{/if}{#if !p.local && rs.locallyMuted.includes(p.identity)}<span class="sr">, {t('Muted for you')}</span> 🔕{/if}</span>
		{#if !large}<button type="button" class="hit" onclick={() => (selected = p)} aria-label={t('Options for {name}', { name: rs.nameOf(p) })} data-testid="rv-tile-open"></button>{/if}
	</div>
{/snippet}

<section class="room" class:wide aria-labelledby="rv-h">
	{#if rs.phase === 'loading'}
		<p class="muted" role="status">{t('Loading...')}</p>
	{:else if rs.phase === 'missing'}
		<h1 id="rv-h">{t('Room not found')}</h1>
		<p data-testid="rv-missing">{t('This room does not exist or has ended.')}</p>
		<a href="/speak">{t('Back to rooms')}</a>
	{:else if rs.phase === 'ended'}
		<h1 id="rv-h">{rs.endedBy === 'removed' ? t('You were removed from this room') : rs.endedBy === 'lost' ? t('The connection was lost') : t('You left the room')}</h1>
		<p data-testid="rv-ended">{rs.endedBy}</p>
		<a href="/speak">{t('Back to rooms')}</a>
	{:else if room && (rs.phase === 'lobby' || rs.phase === 'connecting')}
		<h1 id="rv-h" data-testid="rv-title">{room.title}</h1>
		{#if room.description}<p>{room.description}</p>{/if}
		<p class="muted">{room.language} · {room.level} · {room.hostName ?? ''}</p>
		<p>{t('{count} / {max} participants', { count: Math.max(room.memberCount, room.members.length), max: room.maxMembers })}</p>
		{#if session.status !== 'signed-in'}
			<p data-testid="rv-login">{t('You need to be logged in to join this room.')}</p>
			<Button variant="primary" onclick={() => goto(`/login?room=${encodeURIComponent(roomId)}`)} data-testid="rv-signin">{t('Log In')}</Button>
		{:else}
			{#if needsPassword(room) && rs.me !== room.hostId}
				<label>{t('Access code')}<input type="password" bind:value={typed} autocomplete="off" data-testid="rv-password" /></label>
			{/if}
			<Button variant="primary" onclick={joinNow} disabled={rs.phase === 'connecting' || full} data-testid="rv-join">{rs.phase === 'connecting' ? t('Connecting...') : t('Join')}</Button>
		{/if}
		{#if rs.problem}
			<p role="alert" data-testid="rv-problem" hidden={rs.problem === 'limit'}>
				{rs.problem === 'banned' ? t('You are banned') : rs.problem === 'full' ? t('This room is full.') : rs.problem === 'blocked' ? t("You can't join this room.") : rs.problem === 'password' ? t('Incorrect access code') : rs.problem === 'throttled' ? t('Too many attempts. Wait a few minutes and try again.') : rs.problem === 'mic' ? t('Microphone permission required') : t('Unable to join room.')}
			</p>
			{#if rs.problem === 'limit' && limitOpen}
				<Modal title={t('Support Live Chat')} onclose={closeLimit} testid="rv-limit">
					<p>{t('Live chat is currently unavailable due to high server maintenance costs.')}</p>
					<p>{t('Please upgrade to Premium to help support this feature and unlock unlimited access.')}</p>
					<div class="limit-actions">
						<Button variant="quiet" onclick={closeLimit} data-testid="rv-limit-close">{t('Close')}</Button>
						<a class="btn primary" href="/premium" data-testid="rv-limit-upgrade">{t('Upgrade to Pro')}</a>
					</div>
				</Modal>
			{/if}
			{#if rs.problem === 'banned'}
				{#if rs.requestSent}<p role="status">{t('Request sent.')}</p>{:else}<Button onclick={() => rs.requestEntry()} data-testid="rv-request">{t('Request Entry')}</Button>{/if}
			{/if}
		{/if}
		{#if full && !rs.problem}<p role="status">{t('This room is full.')}</p>{/if}
	{:else if room}
		<div class="layout" class:side={wide}>
		<div class="main">
		<header class="bar">
			<div>
				<h1 id="rv-h" data-testid="rv-title">{room.title}</h1>
				<p class="muted">{t('{count} in live', { count: rs.participants.length })}{#if room.isPrivate} · <span data-testid="rv-paused">{t('Paused')}</span>{/if}</p>
			</div>
			<div class="row">
				{#if wide}
					<span class="dotwrap">
						<Button onclick={() => (chatOpen = !chatOpen)} aria-expanded={chatOpen} aria-controls="rv-chat" data-testid="rv-chat-toggle">{t('Chat')}{#if unread}<span class="sr">, {t('{count} unread messages', { count: unread })}</span>{/if}</Button>
						{#if unread}<span class="badge" aria-hidden="true" data-testid="rv-chat-badge">{unread > 99 ? '99+' : unread}</span>{/if}
					</span>
				{/if}
				<Button variant={rs.micOn ? 'primary' : undefined} onclick={() => rs.toggleMic()} aria-pressed={rs.micOn} data-testid="rv-mic">{rs.micOn ? t('Mute') : t('Unmute')}</Button>
				<Button variant={rs.cameraOn ? 'primary' : undefined} onclick={() => rs.toggleCamera()} aria-pressed={rs.cameraOn} data-testid="rv-cam">{rs.cameraOn ? t('Stop Cam') : t('Start Cam')}</Button>
				<span class="dotwrap">
					<Button onclick={() => (menu = true)} data-testid="rv-menu">{t('Settings')}</Button>
					{#if rs.isHost && rs.pendingRequests > 0}<span class="dot" data-testid="rv-menu-dot"><span class="sr">{t('Requests')}</span></span>{/if}
				</span>
				<Button onclick={() => (confirmLeave = true)} data-testid="rv-leave">{t('Leave')}</Button>
			</div>
		</header>
		{#if rs.audioBlocked}<Button variant="primary" onclick={() => rs.enableAudio()} data-testid="rv-audio">{t('Enable room audio')}</Button>{/if}
		{#if rs.problem === 'mic'}<p role="alert">{t('Microphone permission required')}</p>{/if}
		{#if rs.problem === 'camera'}<p role="alert">{t('Camera permission required')}</p>{/if}
		{#if rs.problem === 'screen'}<p role="alert">{t('Could not share the screen.')}</p>{/if}

		{#if big}
			<div class="spot" data-testid="rv-spotlight">
				{@render tile(big, true)}
				<button type="button" class="close" onclick={() => (fullScreen ? (fullScreen = null) : (dismissedSpot = room.spotlightedUserId))} aria-label={t('Close')} data-testid="rv-spot-close">✕</button>
			</div>
		{:else if showFeature && feature === 'whiteboard' && rs.boardOwner}
			{#key rs.boardOwner}
				<Whiteboard roomId={room.id} owner={rs.boardOwner} me={rs.me} ownerName={memberName(rs.boardOwner)} canClose={rs.isHost || rs.boardOwner === rs.me} onclose={() => rs.stopFeature()} onfail={() => (notice = t('That did not work. Please try again.'))} />
			{/key}
		{:else if showFeature && feature === 'youtube' && rs.youtubeUrl}
			{#key rs.youtubeUrl}
				<RoomYouTube url={rs.youtubeUrl} isHost={rs.isHost} state={room.activeFeatureState} onsync={(s, sec) => rs.syncYoutube(s, sec)} onstop={() => rs.stopFeature()} />
			{/key}
		{:else}
			<div class="grid" data-testid="rv-grid">
				{#each rs.participants as p (p.identity)}{@render tile(p)}{/each}
			</div>
		{/if}

		<ul class="people" data-testid="rv-people" aria-label={t('Participants')}>
			{#each roster as m (m.uid)}
				<li class="person" class:speaking={m.live?.speaking} data-testid="rv-person" data-speaking={m.live?.speaking ? 'true' : 'false'}>
					<b>{m.displayName ?? t('Guest')}{#if m.isHost} · {t('Host')}{/if}</b>
					<span class="muted">{m.live ? (m.live.micOn ? t('Speaking allowed') : t('Muted')) : t('Connecting...')}</span>
					{#if rs.isHost && m.uid !== rs.me}<Button variant="quiet" onclick={() => (confirmKick = m.uid)} data-testid="rv-kick">{t('Remove')}</Button>{/if}
				</li>
			{/each}
		</ul>
		{#if rs.isHost && room.joinRequests.length}
			<div class="requests" data-testid="rv-requests">
				<h2>{t('Requests to rejoin')}</h2>
				<ul>
					{#each room.joinRequests as r (r.uid)}
						<li>{r.displayName} <Button variant="quiet" onclick={() => rs.resolveRequest(r.uid, true)} data-testid="rv-approve">{t('Approve')}</Button> <Button variant="quiet" onclick={() => rs.resolveRequest(r.uid, false)}>{t('Deny')}</Button></li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if notice}<p role="status" data-testid="rv-notice">{notice}</p>{/if}
		</div>
		{#if showChat}
		<div class="chat" id="rv-chat">
			<h2>{t('Chat')}</h2>
			<ol class="msgs" data-testid="rv-msgs" aria-live="polite">
				{#each rs.messages as m (m.id)}<li class:mine={m.senderId === rs.me}><b>{m.senderName}</b> {m.text}</li>{/each}
			</ol>
			<form onsubmit={submitChat} class="row">
				<input bind:value={text} maxlength="1000" placeholder={t('Type a message...')} aria-label={t('Type a message...')} data-testid="rv-text" />
				<Button type="submit" variant="primary" data-testid="rv-send">{t('Send')}</Button>
			</form>
		</div>
		{/if}
		</div>
	{/if}
</section>

{#if menu && room}
	<Modal title={t('Settings')} onclose={() => (menu = false)} testid="rv-menu-dialog">
		<h3>{t('Media')}</h3>
		<div class="opts">
			{#if rs.canFlip}<Button onclick={() => rs.flipCamera()} disabled={!rs.cameraOn} data-testid="rv-flip">{t('Flip')}</Button>{/if}
			<Button onclick={() => ((menu = false), rs.toggleScreenShare())} aria-pressed={rs.screenOn} data-testid="rv-screen">{rs.screenOn ? t('Stop sharing') : t('Share Screen')}</Button>
			{#if feature !== 'none'}<Button onclick={() => ((menu = false), (tiles = !tiles))} data-testid="rv-tiles">{tiles ? t('Board') : t('Tiles')}</Button>{/if}
			{#if rs.isHost}
				<Button onclick={() => ((menu = false), rs.grantBoard(rs.me))} data-testid="rv-myboard">{t('My Board')}</Button>
				{#if rs.pendingRequests > 0}<Button onclick={() => ((menu = false), (requests = true))} data-testid="rv-open-requests">{t('Requests')} ({rs.pendingRequests})</Button>{/if}
			{:else}
				<Button onclick={() => ((menu = false), rs.toggleBoardRequest())} aria-pressed={rs.hasBoardRequest} data-testid="rv-board-request">{rs.hasBoardRequest ? t('Waiting...') : t('Share Board')}</Button>
			{/if}
			<Button onclick={openYoutube} aria-pressed={!rs.isHost && rs.hasYoutubeRequest} data-testid="rv-yt">{rs.isHost ? t('YouTube') : rs.hasYoutubeRequest ? t('Waiting...') : t('Req Video')}</Button>
		</div>
		{#if rs.isHost}
			<h3>{t('Host Tools')}</h3>
			<div class="opts">
				<Button onclick={() => ((menu = false), (edit = { title: room.title, description: room.description ?? '' }))} data-testid="rv-edit">{t('Edit')}</Button>
				<Button onclick={() => rs.setLocked(!room.isPrivate)} aria-pressed={room.isPrivate} data-testid="rv-lock">{room.isPrivate ? t('Resume') : t('Pause')}</Button>
				<Button onclick={() => ((menu = false), (manage = 'mutes'))} data-testid="rv-mutes">{t('Mutes')}</Button>
				<Button onclick={() => ((menu = false), (manage = 'bans'))} data-testid="rv-bans">{t('Bans')}</Button>
			</div>
			<p class="muted small">{room.isPrivate ? t('The room is hidden from the list. People with the link can still join.') : t('Pause hides the room from the list.')}</p>
		{/if}
		<h3>{t('General')}</h3>
		<div class="opts">
			<Button onclick={() => ((menu = false), (inviting = true))} data-testid="rv-invite">{t('Invite')}</Button>
			<Button onclick={() => ((menu = false), (stats = true))} data-testid="rv-stats">{t('Live Performance')}</Button>
			<Button onclick={() => ((menu = false), (reporting = { reason: 'Spam', description: '', sending: false }))} data-testid="rv-report">{t('Report')}</Button>
			<Button onclick={() => ((menu = false), (confirmLeave = true))} data-testid="rv-menu-leave">{t('Leave')}</Button>
			<Button variant="quiet" onclick={() => (menu = false)}>{t('Close')}</Button>
		</div>
	</Modal>
{/if}

{#if inviting && room}
	<Modal bind:this={inviteModal} title={t('Invite')} onclose={closeInvite} testid="rv-invite-dialog">
		<LessonShareBody title={room.title} text={roomShareText(room)} link={roomShareLink(room.id)} onclose={() => inviteModal?.close()} />
	</Modal>
{/if}

{#if requests && room}
	<Modal title={t('Requests')} onclose={() => (requests = false)} testid="rv-requests-dialog">
		<h3>{t('Board Requests')}</h3>
		{#if room.boardRequests.length === 0}<p class="muted">{t('No pending requests.')}</p>{/if}
		<ul class="list">
			{#each room.boardRequests as uid (uid)}
				<li>{memberName(uid)} <Button variant="primary" onclick={() => ((requests = false), rs.grantBoard(uid))} data-testid="rv-board-accept">{t('Accept')}</Button></li>
			{/each}
		</ul>
		<h3>{t('Video Requests')}</h3>
		{#if room.youtubeRequests.length === 0}<p class="muted">{t('No pending requests.')}</p>{/if}
		<ul class="list">
			{#each room.youtubeRequests as r, i (i)}
				<li>
					<span>{memberName(String(r.userId ?? ''))}<br /><span class="muted small url">{String(r.url ?? '')}</span></span>
					<Button variant="primary" onclick={() => ((requests = false), rs.playYoutube(String(r.url ?? ''), r))} data-testid="rv-yt-accept">{t('Play')}</Button>
				</li>
			{/each}
		</ul>
		<Button variant="quiet" onclick={() => (requests = false)}>{t('Close')}</Button>
	</Modal>
{/if}

{#if edit}
	<Modal title={t('Edit Room')} onclose={() => (edit = null)} testid="rv-edit-dialog">
		<form onsubmit={saveEdit} class="form">
			<label>{t('Topic')}<input bind:value={edit.title} maxlength="100" data-testid="rv-edit-title" /></label>
			<label>{t('Description')}<input bind:value={edit.description} maxlength="500" data-testid="rv-edit-description" /></label>
			<div class="row"><Button variant="quiet" onclick={() => (edit = null)}>{t('Cancel')}</Button><Button type="submit" variant="primary" data-testid="rv-edit-save">{t('Save')}</Button></div>
		</form>
	</Modal>
{/if}

{#if ytInput}
	<Modal title={t('Watch YouTube')} onclose={() => (ytInput = null)} testid="rv-yt-dialog">
		<form onsubmit={submitYoutube} class="form">
			<label>{t('Paste YouTube Link...')}<input bind:value={ytInput.url} type="url" inputmode="url" aria-invalid={!!ytInput.error} data-testid="rv-yt-url" /></label>
			{#if ytInput.error}<p role="alert" data-testid="rv-yt-error">{ytInput.error}</p>{/if}
			<div class="row"><Button variant="quiet" onclick={() => (ytInput = null)}>{t('Cancel')}</Button><Button type="submit" variant="primary" data-testid="rv-yt-submit">{rs.isHost ? t('Play Video') : t('Req Video')}</Button></div>
		</form>
	</Modal>
{/if}

{#if selected && room}
	{@const p = selected}
	{@const uid = rs.uidOf(p)}
	<Modal title={label(p)} onclose={() => (selected = null)} testid="rv-options">
		<div class="opts">
			<Button onclick={() => ((selected = null), (fullScreen = uid))} data-testid="rv-fullscreen">{t('Full Screen')}</Button>
			{#if p.local}
				<Button onclick={() => ((selected = null), rs.toggleMic())}>{rs.micOn ? t('Mute') : t('Unmute')}</Button>
				<Button onclick={() => ((selected = null), rs.toggleCamera())}>{rs.cameraOn ? t('Stop Cam') : t('Start Cam')}</Button>
				{#if rs.canFlip && rs.cameraOn}<Button onclick={() => ((selected = null), rs.flipCamera())}>{t('Flip')}</Button>{/if}
			{:else}
				<!-- _initiatePrivateChat: the chat opens in a new tab, so the call goes on here (Flutter collapses the room) -->
				<a class="btnlink" href={`/inbox?with=${encodeURIComponent(uid)}`} target="_blank" rel="noopener" onclick={() => (selected = null)} data-testid="rv-message">{t('Message')}</a>
				<Button onclick={() => rs.toggleLocalMute(uid)} aria-pressed={rs.locallyMuted.includes(uid)} data-testid="rv-local-mute">{rs.locallyMuted.includes(uid) ? t('Unmute for me') : t('Mute for me')}</Button>
			{/if}
			{#if rs.isHost}
				<Button onclick={() => ((selected = null), rs.setSpotlight(room.spotlightedUserId === uid ? null : uid))} data-testid="rv-spotlight-toggle">{room.spotlightedUserId === uid ? t('Un-Spot') : t('Spotlight')}</Button>
				{#if !p.local}<Button variant="quiet" onclick={() => ((selected = null), (confirmKick = uid))} data-testid="rv-ban">{t('Ban')}</Button>{/if}
			{/if}
			<Button variant="quiet" onclick={() => (selected = null)}>{t('Close')}</Button>
		</div>
	</Modal>
{/if}

{#if manage && room}
	<Modal title={manage === 'bans' ? t('Ban Users') : t('Manage Audio')} onclose={() => (manage = null)} testid="rv-manage">
		{#if guests.length === 0}<p class="muted">{t('No guests in the room.')}</p>{/if}
		<ul class="list">
			{#each guests as m (m.uid)}
				{@const p = liveOf(m.uid)}
				{@const mine = rs.locallyMuted.includes(m.uid)}
				<li data-testid="rv-manage-row">
					<span>
						<b>{m.displayName ?? t('Guest')}</b>
						{#if manage === 'mutes'}<br /><span class="muted small" data-testid="rv-manage-status">{!p ? t('Not Connected') : p.speaking ? t('Speaking...') : p.micOn ? t('Mic On') : t('Muted')}{#if mine} · {t('Muted for you')}{/if}</span>{/if}
					</span>
					{#if manage === 'bans'}
						<Button variant="quiet" onclick={() => ((manage = null), (confirmKick = m.uid))} data-testid="rv-manage-ban">{t('Ban')}</Button>
					{:else}
						<Button onclick={() => rs.toggleLocalMute(m.uid)} aria-pressed={mine} data-testid="rv-manage-mute">{mine ? t('Unmute for me') : t('Mute for me')}</Button>
					{/if}
				</li>
			{/each}
		</ul>
		{#if manage === 'mutes'}<p class="muted small">{t('Muting here only silences that person for you.')}</p>{/if}
		<Button variant="quiet" onclick={() => (manage = null)}>{t('Close')}</Button>
	</Modal>
{/if}

{#if reporting}
	<Modal title={t('Report Room')} onclose={() => (reporting = null)} testid="rv-report-dialog">
		<form onsubmit={sendReport} class="form">
			<fieldset class="reasons">
				<legend>{t('Reason:')}</legend>
				{#each ROOM_REPORT_REASONS as r (r)}
					<label class="radio"><input type="radio" name="rv-reason" value={r} bind:group={reporting.reason} data-testid="rv-report-reason" />{reasonLabel(r)}</label>
				{/each}
			</fieldset>
			<label>{t('Description (Optional)')}<input bind:value={reporting.description} maxlength="2000" data-testid="rv-report-text" /></label>
			<div class="row"><Button variant="quiet" onclick={() => (reporting = null)}>{t('Cancel')}</Button><Button type="submit" variant="primary" disabled={reporting.sending} data-testid="rv-report-send">{t('Report')}</Button></div>
		</form>
	</Modal>
{/if}

{#if stats && room}
	<Modal title={t('Live Performance')} onclose={() => (stats = false)} testid="rv-stats-dialog">
		<dl class="stats">
			<div><dt>{t('In the room')}</dt><dd data-testid="rv-stat-room">{live.inRoom}</dd></div>
			<div><dt>{t('Minutes in the call')}</dt><dd data-testid="rv-stat-minutes">{live.minutes}</dd></div>
			<div><dt>{t('Your speaking time')}</dt><dd data-testid="rv-stat-spoken">{fmtTime(live.spokenSeconds)}</dd></div>
			<div><dt>{t('Chat messages')}</dt><dd data-testid="rv-stat-messages">{live.messages}</dd></div>
		</dl>
		<p class="tip">💡 {t('Tip: Interact with your audience to boost engagement!')}</p>
		<Button variant="quiet" onclick={() => (stats = false)}>{t('Close')}</Button>
	</Modal>
{/if}

{#if confirmKick}
	<Modal title={t('Remove this person?')} onclose={() => (confirmKick = null)} testid="rv-kick-dialog">
		<p>{t('They are removed from the room and cannot join again unless you approve their request.')}</p>
		<div class="row"><Button variant="quiet" onclick={() => (confirmKick = null)}>{t('Cancel')}</Button><Button variant="primary" onclick={doKick} data-testid="rv-kick-confirm">{t('Remove')}</Button></div>
	</Modal>
{/if}
{#if confirmLeave}
	<LeaveConfirm isHost={rs.isHost} onconfirm={() => ((confirmLeave = false), void rs.endCall())} oncancel={() => (confirmLeave = false)} />
{/if}

<style>
	.limit-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		justify-content: flex-end;
		align-items: center;
		margin-block-start: var(--space-4);
	}
	.room {
		display: grid;
		gap: var(--space-3);
		max-inline-size: 64rem;
		margin-inline: auto;
		padding: var(--space-4);
	}
	h1,
	h2,
	h3,
	p {
		margin: 0;
	}
	h3 {
		margin-block: var(--space-3) var(--space-2);
		font-size: 0.8rem;
		color: var(--c-muted);
		text-transform: uppercase;
	}
	.layout,
	.main {
		display: grid;
		gap: var(--space-3);
		min-inline-size: 0;
	}
	.badge {
		position: absolute;
		inset-block-start: -6px;
		inset-inline-end: -6px;
		min-inline-size: 1.25rem;
		padding: 0 0.3rem;
		font-size: 0.75rem;
		font-weight: 700;
		line-height: 1.25rem;
		text-align: center;
		color: #fff;
		background: #c62828;
		border-radius: 999px;
		pointer-events: none;
	}
	/* Desktop: the video and people on the left, the chat in a 20 rem column that stays in view while the page scrolls. */
	@media (min-width: 1100px) {
		.room.wide {
			max-inline-size: 84rem;
		}
		.layout.side {
			grid-template-columns: minmax(0, 1fr) 20rem;
			align-items: start;
		}
		.layout.side .chat {
			position: sticky;
			inset-block-start: calc(var(--learn-header-h, 4.125rem) + var(--space-3));
			display: flex;
			flex-direction: column;
			gap: var(--space-2);
			box-sizing: border-box;
			block-size: calc(100dvh - var(--learn-header-h, 4.125rem) - 2 * var(--space-3));
			padding: var(--space-3);
			background: var(--c-surface);
			border: 1px solid var(--c-border);
			border-radius: var(--radius);
		}
		.layout.side .msgs {
			flex: 1;
			max-block-size: none;
			align-content: start;
		}
	}
	.bar,
	.row,
	.opts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
	}
	.bar {
		justify-content: space-between;
	}
	.muted {
		color: var(--c-muted);
	}
	.small {
		font-size: 0.85rem;
	}
	.dotwrap {
		position: relative;
	}
	.dot {
		position: absolute;
		inset-block-start: -2px;
		inset-inline-end: -2px;
		inline-size: 12px;
		block-size: 12px;
		background: #ffc107;
		border: 2px solid var(--c-surface);
		border-radius: 50%;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	/* _buildParticipantGrid: 3 columns, 4 above 600 px, 5 above 800 px */
	.grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--space-2);
	}
	@media (min-width: 600px) {
		.grid {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
	@media (min-width: 800px) {
		.grid {
			grid-template-columns: repeat(5, minmax(0, 1fr));
		}
	}
	.tile {
		position: relative;
		display: grid;
		place-items: center;
		aspect-ratio: 4 / 5;
		overflow: hidden;
		color: #fff;
		background: #2a2a2a;
		border: 3px solid transparent;
		border-radius: 12px;
	}
	.tile.speaking {
		border-color: #69f0ae;
	}
	.tile.large {
		aspect-ratio: 16 / 9;
		border-radius: var(--radius);
	}
	.tile video {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		object-fit: cover;
	}
	.tile video.contain {
		object-fit: contain;
		background: #000;
	}
	.avatar {
		display: grid;
		place-items: center;
		inline-size: 3rem;
		block-size: 3rem;
		font-size: 1.4rem;
		background: #555;
		border-radius: 50%;
	}
	.name {
		position: absolute;
		inset-block-end: 5px;
		inset-inline-start: 5px;
		max-inline-size: calc(100% - 10px);
		padding: 2px 6px;
		overflow: hidden;
		font-size: 0.75rem;
		text-overflow: ellipsis;
		white-space: nowrap;
		background: rgb(0 0 0 / 0.54);
		border-radius: 4px;
	}
	.hit {
		position: absolute;
		inset: 0;
		background: transparent;
		border: 0;
		cursor: pointer;
	}
	.hit:focus-visible {
		outline: 3px solid var(--c-accent, #2e7d32);
		outline-offset: -3px;
	}
	.spot {
		position: relative;
	}
	.close {
		position: absolute;
		inset-block-start: var(--space-2);
		inset-inline-start: var(--space-2);
		inline-size: 2.5rem;
		block-size: 2.5rem;
		font: inherit;
		color: #fff;
		background: rgb(0 0 0 / 0.5);
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	.people,
	.requests ul,
	.msgs,
	.list {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.list li {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		justify-content: space-between;
	}
	.url {
		display: inline-block;
		max-inline-size: 14rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.person {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		align-items: center;
		padding: var(--space-2) var(--space-3);
		background: var(--c-surface);
		border: 2px solid var(--c-border);
		border-radius: var(--radius);
	}
	.person.speaking {
		border-color: var(--c-accent, #2e7d32);
	}
	.msgs {
		max-block-size: 20rem;
		overflow-y: auto;
	}
	.msgs li.mine {
		text-align: end;
	}
	input {
		flex: 1 1 12rem;
		padding: var(--space-2) var(--space-3);
		font: inherit;
		color: inherit;
		background: var(--c-surface);
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.btnlink {
		display: inline-flex;
		align-items: center;
		min-block-size: 2.5rem;
		padding: var(--space-2) var(--space-3);
		color: inherit;
		text-decoration: none;
		border: 1px solid var(--c-border);
		border-radius: var(--radius);
	}
	.reasons {
		display: grid;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		border: 0;
	}
	.radio {
		display: flex;
		gap: var(--space-2);
		align-items: center;
	}
	.radio input {
		flex: none;
	}
	.stats {
		display: grid;
		gap: var(--space-3);
		margin: 0;
	}
	.stats div {
		display: flex;
		justify-content: space-between;
		gap: var(--space-3);
	}
	.stats dd {
		margin: 0;
		font-size: 1.25rem;
		font-weight: 700;
	}
	.tip {
		padding: var(--space-3);
		background: var(--c-surface);
		border-radius: var(--radius);
	}
	label,
	.form {
		display: grid;
		gap: var(--space-2);
	}
</style>
