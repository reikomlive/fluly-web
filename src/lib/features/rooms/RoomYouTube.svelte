<script lang="ts">
	// SharedYouTubePlayer: everyone watches the video in `activeFeatureData`. The host plays, pauses and seeks, and each action writes
	// `activeFeatureState` {status, position (whole seconds), updatedAt} to the room; everyone else follows it (youtubeSync in domain/rooms.ts).
	import { onDestroy, onMount } from 'svelte';
	import { youtubeSync, type ChatRoom } from '$lib/domain/rooms';
	import { extractYouTubeVideoId } from '$lib/domain/youtube';
	import { loadYouTubeApi } from '$lib/features/playback/drivers';
	import { i18n } from '$lib/state/i18n.svelte';

	let { url, isHost, state: syncState, onsync, onstop }: { url: string; isHost: boolean; state: ChatRoom['activeFeatureState']; onsync: (status: 'playing' | 'paused', seconds: number) => void; onstop: () => void } = $props();
	const t = i18n.t;
	interface Player {
		playVideo(): void;
		pauseVideo(): void;
		seekTo(s: number, allowSeekAhead: boolean): void;
		loadVideoById(id: string): void;
		getCurrentTime(): number;
		getDuration(): number;
		getPlayerState(): number;
		destroy(): void;
	}
	let host = $state<HTMLDivElement>();
	let box = $state<HTMLDivElement>();
	let player: Player | null = null;
	let ready = $state(false);
	let failed = $state(false);
	let playing = $state(false);
	let time = $state(0);
	let duration = $state(0);
	let seeking = $state<number | null>(null);
	/** The browser refused to start the video without a click (autoplay with sound). */
	let needsTap = $state(false);
	let timer: ReturnType<typeof setInterval> | null = null;
	let lastSync = 0;
	const videoId = $derived(extractYouTubeVideoId(url));

	// YT.PlayerState: 1 playing, 3 buffering
	const isPlaying = () => [1, 3].includes(player?.getPlayerState?.() ?? -1);

	function follow() {
		if (isHost || !player || !ready) return;
		const act = youtubeSync(syncState, { playing: isPlaying(), time: player.getCurrentTime?.() ?? 0 });
		if (!act) return;
		if (act.seek !== undefined) player.seekTo(act.seek, true);
		if (act.pause) player.pauseVideo();
		if (act.play) {
			player.playVideo();
			setTimeout(() => (needsTap = !isPlaying() && syncState?.status === 'playing'), 1500);
		}
	}

	onMount(() => {
		if (!videoId) return;
		let off = false;
		void loadYouTubeApi()
			.then((YT) => {
				if (off) return;
				const el = document.createElement('div');
				host?.replaceChildren(el);
				// YoutubePlayerFlags: autoPlay, hideControls (the host's own controls are below), no captions
				player = new (YT as unknown as { Player: new (el: HTMLElement, o: Record<string, unknown>) => Player }).Player(el, {
					videoId,
					width: '100%',
					height: '100%',
					playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, iv_load_policy: 3, cc_load_policy: 0, playsinline: 1, origin: location.origin },
					events: {
						onReady: () => {
							ready = true;
							follow();
						},
						onStateChange: () => (playing = isPlaying())
					}
				});
			})
			.catch(() => (failed = true));
		timer = setInterval(() => {
			if (!player || !ready) return;
			playing = isPlaying();
			if (seeking === null) time = player.getCurrentTime?.() ?? 0;
			duration = player.getDuration?.() ?? 0;
			if (playing) needsTap = false;
			// drift check every 5 seconds (Flutter checks on every rebuild)
			if (Date.now() - lastSync > 5000) {
				lastSync = Date.now();
				follow();
			}
		}, 1000);
		return () => (off = true);
	});
	onDestroy(() => {
		if (timer) clearInterval(timer);
		player?.destroy?.();
	});

	// a new sync state from the host
	$effect(() => {
		void syncState?.updatedAt;
		void syncState?.status;
		void syncState?.position;
		lastSync = Date.now();
		follow();
	});

	function togglePlay() {
		if (!isHost || !player) return;
		const at = player.getCurrentTime?.() ?? 0;
		if (isPlaying()) {
			player.pauseVideo();
			onsync('paused', at);
		} else {
			player.playVideo();
			onsync('playing', at);
		}
	}
	function seekEnd() {
		if (!isHost || !player || seeking === null) return;
		const to = seeking;
		seeking = null;
		player.seekTo(to, true);
		time = to;
		onsync(isPlaying() ? 'playing' : 'paused', to);
	}
	function tapToPlay() {
		needsTap = false;
		player?.playVideo();
		lastSync = 0;
	}
	const fmt = (s: number) => {
		const v = Math.max(0, Math.floor(s));
		const h = Math.floor(v / 3600);
		const m = Math.floor((v % 3600) / 60);
		const sec = String(v % 60).padStart(2, '0');
		return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
	};
</script>

<div class="yt" bind:this={box} data-testid="rv-youtube" data-url={url}>
	{#if !videoId}
		<p role="alert">{t('Not a valid YouTube link')}</p>
	{:else}
		<div class="frame">
			<div class="host" bind:this={host}></div>
			<!-- only the host controls the video: the others cannot click it -->
			<div class="shield" aria-hidden="true"></div>
			{#if failed}<p class="over" role="alert">{t('The video could not be loaded.')}</p>{/if}
			{#if needsTap && !isHost}<button type="button" class="over tap" onclick={tapToPlay} data-testid="rv-yt-tap">{t('Tap to play')}</button>{/if}
		</div>
		<div class="bar">
			{#if isHost}
				<button type="button" onclick={togglePlay} aria-label={playing ? t('Pause') : t('Play')} data-testid="rv-yt-play">{playing ? '❚❚' : '▶'}</button>
			{:else if !playing}
				<span aria-label={t('Paused')}>❚❚</span>
			{/if}
			<span class="time">{fmt(seeking ?? time)} / {fmt(duration)}</span>
			<input
				type="range"
				min="0"
				max={Math.max(1, Math.floor(duration))}
				value={Math.floor(seeking ?? time)}
				disabled={!isHost}
				aria-label={t('Position')}
				oninput={(e) => (seeking = Number((e.currentTarget as HTMLInputElement).value))}
				onchange={seekEnd}
				data-testid="rv-yt-seek"
			/>
			<button type="button" onclick={() => (document.fullscreenElement ? document.exitFullscreen() : box?.requestFullscreen?.())} aria-label={t('Full Screen')}>⛶</button>
			{#if isHost}<button type="button" onclick={onstop} aria-label={t('Stop the video')} data-testid="rv-yt-stop">✕</button>{/if}
		</div>
	{/if}
</div>

<style>
	.yt {
		display: grid;
		gap: 0;
		overflow: hidden;
		color: #fff;
		background: #000;
		border-radius: var(--radius);
	}
	.frame {
		position: relative;
		aspect-ratio: 16 / 9;
	}
	.host,
	.host :global(iframe),
	.shield {
		position: absolute;
		inset: 0;
		inline-size: 100%;
		block-size: 100%;
		border: 0;
	}
	.over {
		position: absolute;
		inset: auto 0 0;
		margin: var(--space-3);
		padding: var(--space-2) var(--space-3);
		color: #fff;
		background: rgb(0 0 0 / 0.6);
		border-radius: var(--radius);
	}
	.tap {
		inset: 40% 30% auto;
		font: inherit;
		border: 1px solid #fff;
		cursor: pointer;
	}
	.bar {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		padding: var(--space-2) var(--space-3);
		background: linear-gradient(transparent, rgb(0 0 0 / 0.8));
	}
	.bar input {
		flex: 1;
		accent-color: #f00;
	}
	.time {
		font-size: 0.8rem;
		white-space: nowrap;
	}
	button {
		min-inline-size: 2.25rem;
		min-block-size: 2.25rem;
		font: inherit;
		color: #fff;
		background: rgb(0 0 0 / 0.5);
		border: 0;
		border-radius: 50%;
		cursor: pointer;
	}
	button:focus-visible {
		outline: 2px solid #fff;
	}
</style>
