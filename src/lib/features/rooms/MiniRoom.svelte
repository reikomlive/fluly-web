<script lang="ts">
	// The floating mini player (MorphingRoomCard's collapsed card): the call goes on while the person uses the rest of the app.
	// Shows the room title and who is speaking, with the microphone and camera toggles, "Return to room" and Leave (with the same
	// confirmation as in the room). A tap on the card returns to the room. Fixed at the bottom end (above the now-playing bar); on a
	// lesson page it is a small pill at the top end so the reader's controls (the bar at the bottom, "Back" at the top start) stay free.
	import { activeCall } from '$lib/state/active-call.svelte';
	import { i18n } from '$lib/state/i18n.svelte';
	import { nowPlaying } from '$lib/state/now-playing.svelte';
	import { session as auth } from '$lib/state/session.svelte';
	import { toast } from '$lib/ui/toast';
	import LeaveConfirm from './LeaveConfirm.svelte';

	let { reading = false }: { reading?: boolean } = $props();
	const t = i18n.t;
	const rs = $derived(activeCall.session);
	let confirm = $state(false);
	const speaker = $derived(rs?.participants.find((p) => p.speaking) ?? null);
	const href = $derived(rs ? `/speak/room/${encodeURIComponent(rs.roomId)}` : '/speak');

	// The call ended while the person was elsewhere (removed by the host, the room was closed, the connection was lost).
	$effect(() => {
		const s = rs;
		if (!s || s.phase !== 'ended') return;
		if (s.endedBy === 'removed') toast(t('You were removed from this room'));
		else if (s.endedBy === 'lost') toast(t('The connection was lost'));
		s.close();
		activeCall.session = null;
	});
	// Signing out ends the call.
	$effect(() => {
		if (auth.status === 'guest' && rs) void rs.leave();
	});
	async function end() {
		confirm = false;
		await rs?.endCall();
	}
</script>

{#if rs}
	<section class="mini" class:reading class:lifted={nowPlaying.active && !reading} aria-label={rs.room?.title ?? t('Speak')} data-testid="mini-room">
		<a class="info" {href} data-testid="mini-title">
			<span class="live" class:talking={!!speaker} aria-hidden="true"></span>
			<span class="text">
				<b class="title">{rs.room?.title ?? ''}</b>
				{#if !reading}<span class="who" data-testid="mini-speaking">{speaker ? t('Speaking...') + ' ' + rs.nameOf(speaker) : t('{count} in live', { count: rs.participants.length })}</span>{/if}
			</span>
		</a>
		{#if speaker && reading}<span class="sr" role="status">{t('Speaking...')} {rs.nameOf(speaker)}</span>{/if}
		<div class="controls">
			<button type="button" class:off={!rs.micOn} onclick={() => rs.toggleMic()} aria-label={rs.micOn ? t('Mute') : t('Unmute')} data-testid="mini-mic">
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM19 10v2a7 7 0 0 1-14 0v-2M12 19v3" />{#if !rs.micOn}<path d="M4 4l16 16" />{/if}</svg>
			</button>
			{#if !reading}
				<button type="button" class:off={!rs.cameraOn} onclick={() => rs.toggleCamera()} aria-label={rs.cameraOn ? t('Stop Cam') : t('Start Cam')} data-testid="mini-cam">
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h12v10H3zM15 11l6-3v8l-6-3" />{#if !rs.cameraOn}<path d="M4 4l16 16" />{/if}</svg>
				</button>
			{/if}
			<a class="btn" {href} aria-label={t('Return to room')} data-testid="mini-return">
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-8 8M10 20H4v-6M4 20l8-8" /></svg>
			</a>
			<button type="button" class="leave" onclick={() => (confirm = true)} aria-label={t('Leave')} data-testid="mini-leave">
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
			</button>
		</div>
	</section>
	{#if confirm}<LeaveConfirm isHost={rs.isHost} onconfirm={end} oncancel={() => (confirm = false)} />{/if}
{/if}

<style>
	.mini {
		position: fixed;
		inset-block-end: calc(1rem + env(safe-area-inset-bottom, 0px));
		inset-inline-end: 1rem;
		z-index: 30;
		display: grid;
		gap: 0.5rem;
		inline-size: 11rem;
		padding: 0.6rem;
		color: #fff;
		background: #121212;
		border: 1px solid #3a3a3a;
		border-radius: 16px;
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.35);
	}
	/* above the now-playing bar */
	.mini.lifted {
		inset-block-end: calc(5rem + env(safe-area-inset-bottom, 0px));
	}
	/* a lesson page: a small pill at the top end */
	.mini.reading {
		inset-block: 0.6rem auto;
		inset-inline-end: 0.6rem;
		display: flex;
		align-items: center;
		inline-size: auto;
		max-inline-size: min(17rem, calc(100vw - 8rem));
		padding: 0.3rem 0.4rem 0.3rem 0.7rem;
		border-radius: 999px;
	}
	.info {
		display: flex;
		gap: 0.45rem;
		align-items: center;
		min-inline-size: 0;
		color: inherit;
		text-decoration: none;
	}
	.info:focus-visible,
	button:focus-visible,
	.btn:focus-visible {
		outline: 2px solid #fff;
		outline-offset: 2px;
	}
	.text {
		display: grid;
		min-inline-size: 0;
	}
	.title,
	.who {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.title {
		font-size: 0.85rem;
	}
	.who {
		font-size: 0.75rem;
		color: #cfcfcf;
	}
	.live {
		flex: none;
		inline-size: 0.5rem;
		block-size: 0.5rem;
		background: #4caf50;
		border-radius: 50%;
	}
	.live.talking {
		box-shadow: 0 0 0 3px rgb(105 240 174 / 0.55);
	}
	.controls {
		display: flex;
		gap: 0.3rem;
		justify-content: space-between;
	}
	.reading .controls {
		flex: none;
		gap: 0.15rem;
	}
	.controls button,
	.btn {
		display: inline-grid;
		place-items: center;
		inline-size: 2.25rem;
		block-size: 2.25rem;
		padding: 0;
		color: #fff;
		background: #2e2e2e;
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	.controls .off {
		color: #ff8a80;
	}
	.controls .leave {
		background: #b3261e;
	}
	svg {
		inline-size: 1.15rem;
		block-size: 1.15rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.sr {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
</style>
