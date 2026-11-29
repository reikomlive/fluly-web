// Sounds of Lingua Squash. Flutter plays one effect: assets/audio/gem_shatter.mp3 when a word is squashed (LinguaSquashGame.playSquashSound, not after the
// game is over). The file is copied to static/squash/ and fetched only when the first run starts with the sound on, never with the page.
// Flutter has no mute setting for it, so the web adds one (stored under the web-only key `fluly_web.squash_muted`); a muted run never downloads the file.
import type { PrefsStore } from '$lib/storage/prefs';

export const SQUASH_SOUND_URL = '/squash/gem_shatter.mp3';
export const MUTE_KEY = 'fluly_web.squash_muted';

export interface SoundPlayer {
	preload(): void;
	play(): void;
}

export function createSoundPlayer(make: (src: string) => { currentTime: number; preload: string; load(): void; play(): Promise<void> | void } = (src) => new Audio(src)): SoundPlayer {
	let audio: ReturnType<typeof make> | null = null;
	const get = () => {
		if (!audio) {
			audio = make(SQUASH_SOUND_URL);
			audio.preload = 'auto';
		}
		return audio;
	};
	return {
		preload: () => get().load(),
		play() {
			try {
				const a = get();
				a.currentTime = 0;
				// a refused play (autoplay policy, a missing file) must never disturb the game: Flutter logs "Effect Player Error" and moves on
				void Promise.resolve(a.play()).catch(() => undefined);
			} catch {
				// no audio support
			}
		}
	};
}

export class SquashSound {
	private player: SoundPlayer | null = null;
	muted: boolean;

	constructor(
		private prefs: PrefsStore,
		private makePlayer: () => SoundPlayer = () => createSoundPlayer()
	) {
		this.muted = prefs.getBool(MUTE_KEY) === true;
	}

	setMuted(muted: boolean): void {
		this.muted = muted;
		try {
			this.prefs.setBool(MUTE_KEY, muted);
		} catch {
			// kept for this visit only
		}
		if (!muted) this.prepare();
	}

	/** Called when a run starts (a user gesture): loads the file now so the first squash is not late. Does nothing while muted. */
	prepare(): void {
		if (this.muted) return;
		this.player ??= this.makePlayer();
		this.player.preload();
	}

	/** A word was squashed. Silent while muted or when the run is over. */
	squash(over = false): void {
		if (this.muted || over) return;
		this.player ??= this.makePlayer();
		this.player.play();
	}
}
