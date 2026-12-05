// Media drivers behind PlaybackController. Each is created lazily on first Play.
export interface MediaDriver {
	play(): void;
	pause(): void;
	seek(seconds: number): void;
	time(): number;
	duration(): number;
	playing(): boolean;
	setRate(rate: number): void;
	destroy(): void;
	/** Resolves once metadata is known (or after a short grace period). */
	ready: Promise<void>;
}

/** Direct audio or video through a real media element (the plan's `<audio>`; `<video>` for video lessons). */
export function createElementDriver(url: string, kind: 'audio' | 'video', container: HTMLElement | null): MediaDriver {
	const el = document.createElement(kind);
	el.preload = 'metadata';
	el.src = url;
	el.setAttribute('playsinline', '');
	if (kind === 'video') {
		(el as HTMLVideoElement).controls = false;
		el.className = 'lesson-video';
		container?.replaceChildren(el);
	} else {
		el.setAttribute('aria-hidden', 'true');
	}
	const ready = new Promise<void>((resolve) => {
		if (el.readyState >= 1) return resolve();
		el.addEventListener('loadedmetadata', () => resolve(), { once: true });
		el.addEventListener('error', () => resolve(), { once: true });
		setTimeout(resolve, 1500); // Flutter waits up to 15 x 100 ms for a duration.
	});
	return {
		ready,
		play: () => void el.play().catch(() => undefined),
		pause: () => el.pause(),
		seek: (s) => {
			el.currentTime = Math.max(0, s);
		},
		time: () => el.currentTime || 0,
		duration: () => (Number.isFinite(el.duration) ? el.duration : 0),
		playing: () => !el.paused && !el.ended,
		setRate: (r) => {
			el.playbackRate = r;
		},
		destroy: () => {
			el.pause();
			el.removeAttribute('src');
			el.load();
			el.remove();
		}
	};
}

interface YTPlayer {
	playVideo(): void;
	pauseVideo(): void;
	seekTo(s: number, allowSeekAhead: boolean): void;
	getCurrentTime(): number;
	getDuration(): number;
	getPlayerState(): number;
	setPlaybackRate(r: number): void;
	destroy(): void;
	/** Documented but not in every player build: turns a player module (captions, cc) off. */
	unloadModule?(name: string): void;
}
interface YTNamespace {
	Player: new (el: HTMLElement, opts: Record<string, unknown>) => YTPlayer;
}
declare global {
	interface Window {
		YT?: YTNamespace;
		onYouTubeIframeAPIReady?: () => void;
	}
}

let ytApi: Promise<YTNamespace> | null = null;
/** The IFrame API is only fetched after the user presses Play (a thumbnail facade stands in before). */
export function loadYouTubeApi(): Promise<YTNamespace> {
	ytApi ??= new Promise((resolve, reject) => {
		if (window.YT?.Player) return resolve(window.YT);
		const previous = window.onYouTubeIframeAPIReady;
		window.onYouTubeIframeAPIReady = () => {
			previous?.();
			resolve(window.YT as YTNamespace);
		};
		const s = document.createElement('script');
		s.src = 'https://www.youtube.com/iframe_api';
		s.async = true;
		s.onerror = () => reject(new Error('YouTube API failed to load'));
		document.head.appendChild(s);
	});
	return ytApi;
}

export async function createYouTubeDriver(videoId: string, container: HTMLElement, onEnded?: () => void): Promise<MediaDriver> {
	const YT = await loadYouTubeApi();
	const host = document.createElement('div');
	container.replaceChildren(host);
	let ready!: () => void;
	const readyPromise = new Promise<void>((r) => (ready = r));
	const player = new YT.Player(host, {
		videoId,
		width: '100%',
		height: '100%',
		playerVars: { playsinline: 1, controls: 1, fs: 0, rel: 0, iv_load_policy: 3, cc_load_policy: 0, origin: location.origin },
		// PlayerState.ended is 0 (reader_screen_web.dart: the web YouTube listener marks the lesson complete)
		events: {
			onReady: () => {
				captionsOff();
				ready();
			},
			onStateChange: (e: { data: number }) => {
				if (e.data === 1) captionsOff(); // the module loads again with the first frames when the viewer keeps captions on in YouTube
				if (e.data === 0) onEnded?.();
			}
		}
	});
	// The reader draws its own sentence captions (the Captions switch); YouTube's own track, which a viewer's account setting turns on whatever
	// cc_load_policy says, would be a second layer over the first.
	const captionsOff = () => {
		try {
			player.unloadModule?.('captions');
			player.unloadModule?.('cc');
		} catch {
			// a player without the module API keeps its own captions
		}
	};
	setTimeout(ready, 4000);
	return {
		ready: readyPromise,
		play: () => player.playVideo(),
		pause: () => player.pauseVideo(),
		seek: (s) => player.seekTo(Math.max(0, s), true),
		time: () => player.getCurrentTime?.() ?? 0,
		duration: () => player.getDuration?.() ?? 0,
		playing: () => player.getPlayerState?.() === 1,
		setRate: (r) => player.setPlaybackRate?.(r),
		destroy: () => player.destroy?.()
	};
}
