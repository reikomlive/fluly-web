// PlaybackController: one per lesson view. Owns the media driver, the 100 ms sync loop
// (reader_screen_web.dart `_checkSync`), sentence mode, resume position and listening time.
import type { LessonView } from '../../domain/lesson-view';
import { extractYouTubeVideoId } from '../../domain/youtube';
import { youtubeIdForLesson } from '../../domain/media';
import { sentenceAt } from '../../domain/transcript';
import { offlineSrc } from '../downloads/offline-src';
import type { MediaDriver } from './drivers';
import type { Tts } from './tts';

export interface PlaybackHooks {
	/** Called once per second of actual playback. */
	onListeningSecond?: (totalSeconds: number) => void;
	onActiveSentence?: (index: number) => void;
	/** Next sentence, from `index` (the one being left): `_goToNextSentence` and `_playNextContinuous` run the auto-mark first. */
	onNextSentence?: (index: number) => void;
	/** The YouTube player reached its end (the only media end that completes a lesson on web). */
	onYouTubeEnded?: () => void;
	getResumeMs: () => number | null;
	mediaContainer: () => HTMLElement | null;
	/** Flutter keeps syncing in sentence mode only above its 900 px breakpoint. */
	isWide: () => boolean;
}

const YT_FALLBACK_MS = 8000;

export class PlaybackController {
	playing = $state(false);
	loading = $state(false);
	time = $state(0);
	duration = $state(0);
	rate = $state(1);
	activeIndex = $state(-1);
	sentenceMode = $state(false);
	youtubeFallback = $state(false);
	failed = $state(false);
	/** Replaced when the sentences come from a subtitle file, so the bar (sentence mode, seek) follows. */
	view = $state.raw<LessonView>() as LessonView;

	private driver: MediaDriver | null = null;
	private timer: ReturnType<typeof setInterval> | null = null;
	private ytTimer: ReturnType<typeof setTimeout> | null = null;
	private singleSentence = false;
	private resumed = false;
	private listened = 0;
	private lastTick = 0;
	private tts: Tts | null = null;
	private ttsRunning = false;

	constructor(
		view: LessonView,
		private hooks: PlaybackHooks
	) {
		this.view = view;
	}

	setView(view: LessonView): void {
		this.view = view;
	}

	/** The owner changes when playback moves between a lesson view and the global now-playing bar. */
	setHooks(hooks: PlaybackHooks): void {
		this.hooks = hooks;
	}

	/** Direct audio keeps playing across in-app navigation (a detached media element); video/YouTube/TTS do not. */
	get survivesNavigation(): boolean {
		return this.playing && this.view.mediaKind === 'audio' && this.youtubeId === null;
	}

	pause(): void {
		if (this.playing) void this.toggle();
	}

	/**
	 * The word card opens (reader_screen_web.dart:1855-1865): media and TTS stop. Returns what was playing so the card can resume
	 * it on close; `singleSentence` is left alone so a paused sentence replay is still a sentence replay.
	 */
	pauseForCard(): 'media' | 'tts' | null {
		if (this.driver?.playing()) {
			this.driver.pause();
			this.playing = false;
			return 'media';
		}
		if (this.ttsRunning) {
			this.ttsRunning = false;
			this.currentRun = null;
			this.tts?.stop();
			this.playing = false;
			return 'tts';
		}
		return null;
	}

	/** `_playMedia` after the card closes: plays from where it paused, no sentence replay, no seek. */
	resumeMedia(): void {
		const d = this.driver;
		if (!d || d.playing()) return;
		d.play();
		this.poll();
	}

	get hasMedia(): boolean {
		return this.view.mediaKind !== 'none' && this.view.mediaUrl !== null;
	}
	get listenedSeconds(): number {
		return this.listened;
	}
	get canSpeak(): boolean {
		return !this.hasMedia && this.view.chunks.length > 0 && typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
	}
	get hasTimedText(): boolean {
		return this.view.starts !== null;
	}
	get youtubeId(): string | null {
		if (!this.hasMedia || !this.view.mediaUrl) return null;
		const isYt = /youtube\.com|youtu\.be/i.test(this.view.mediaUrl.split('?')[0]) || this.view.id.startsWith('yt_');
		if (!isYt) return null;
		return youtubeIdForLesson(this.view, this.view.mediaUrl, extractYouTubeVideoId);
	}

	async toggle(): Promise<void> {
		if (this.hasMedia) return this.toggleMedia();
		if (this.canSpeak) return this.toggleTts();
	}

	private async ensureDriver(): Promise<MediaDriver | null> {
		if (this.driver) return this.driver;
		this.loading = true;
		try {
			const url = this.view.mediaUrl as string;
			const yt = this.youtubeId;
			const container = this.hooks.mediaContainer();
			// The driver code (and the YouTube IFrame API) is fetched only now, on the first Play.
			const drivers = await import('./drivers');
			if (yt && container) this.driver = await drivers.createYouTubeDriver(yt, container, () => this.hooks.onYouTubeEnded?.());
			else if (yt) throw new Error('no container');
			else {
				// A downloaded episode plays from the stored file, also without a connection (features/downloads).
				const src = this.view.mediaKind === 'audio' ? await offlineSrc(this.view.id, url) : url;
				this.driver = drivers.createElementDriver(src, this.view.mediaKind === 'video' ? 'video' : 'audio', container);
			}
			await this.driver.ready;
			this.driver.setRate(this.rate);
			this.startLoop();
			return this.driver;
		} catch {
			this.failed = true;
			this.driver?.destroy();
			this.driver = null;
			return null;
		} finally {
			this.loading = false;
		}
	}

	private async toggleMedia(): Promise<void> {
		const d = await this.ensureDriver();
		if (!d) return;
		if (d.playing()) {
			d.pause();
			this.singleSentence = false;
			this.playing = false;
			return;
		}
		// Press Play on an active sentence: replay just that sentence (`_togglePlaybackWeb`).
		if (this.activeIndex !== -1 && this.view.starts) {
			this.singleSentence = true;
			d.seek(this.view.starts[this.activeIndex]);
		}
		await this.playWithResume(d);
	}

	/** `_playMedia`: seek to the saved resume position first, then play. */
	private async playWithResume(d: MediaDriver): Promise<void> {
		const resume = this.resumed ? null : this.hooks.getResumeMs();
		this.resumed = true;
		if (resume !== null && resume > 0 && !(this.activeIndex !== -1 && this.singleSentence)) {
			d.seek(resume / 1000);
		}
		d.play();
		if (this.youtubeId) {
			if (this.ytTimer) clearTimeout(this.ytTimer);
			this.ytTimer = setTimeout(() => {
				if (!this.playing) this.youtubeFallback = true;
			}, YT_FALLBACK_MS);
		}
		this.poll();
	}

	private startLoop(): void {
		if (this.timer) return;
		this.timer = setInterval(() => this.poll(), 100);
	}

	/** `_checkSync`. Exposed for tests. */
	poll(): void {
		const d = this.driver;
		if (!d) return;
		const t = d.time();
		const playing = d.playing();
		this.time = t;
		this.duration = d.duration();
		this.playing = playing;
		if (playing) {
			this.youtubeFallback = false;
			const now = performance.now();
			if (this.lastTick === 0) this.lastTick = now;
			while (now - this.lastTick >= 1000) {
				this.lastTick += 1000;
				this.listened += 1;
				this.hooks.onListeningSecond?.(this.listened);
			}
		} else {
			this.lastTick = 0;
		}
		const starts = this.view.starts;
		const ends = this.view.ends;
		if (!playing || !starts || !ends) return;

		if (this.sentenceMode && this.singleSentence && this.activeIndex >= 0 && this.activeIndex < ends.length) {
			if (t >= ends[this.activeIndex] - 0.05) {
				d.pause();
				this.singleSentence = false;
				this.playing = false;
				return;
			}
		}
		if (this.hooks.isWide() || !this.sentenceMode) {
			const lines = starts.map((s, i) => ({ text: '', start: s, end: ends[i] }));
			const idx = sentenceAt(lines, t, this.activeIndex);
			if (idx !== -1 && idx !== this.activeIndex) this.setActive(idx);
		}
	}

	/**
	 * A tap on a sentence (not on a word), `onSentenceTap` in reader_screen_web.dart:3083-3092: media with a transcript seeks there and
	 * plays that sentence; a text-only lesson speaks it. Anything else does nothing.
	 */
	async tapSentence(index: number): Promise<void> {
		const starts = this.view.starts;
		if (this.hasMedia && starts) {
			if (index < 0 || index >= starts.length) return;
			const d = await this.ensureDriver();
			if (!d) return;
			this.resumed = true; // an explicit seek replaces the saved resume position (_resumePositionMs = null)
			this.singleSentence = true; // sentence mode: just this sentence
			this.setActive(index);
			d.seek(starts[index]);
			this.time = starts[index];
			await this.playWithResume(d);
		} else if (this.canSpeak && index >= 0 && index < this.view.chunks.length) {
			this.ttsRunning = false;
			this.tts?.stop();
			await this.speakFrom(index);
		}
	}

	/** The seek slider and the +-10 s buttons (`_seekToTime`, `_seekRelative`): the position moves at once, whether or not it is playing. */
	async seekTo(seconds: number): Promise<void> {
		if (!this.hasMedia) return;
		const d = await this.ensureDriver();
		if (!d) return;
		const total = d.duration();
		const to = Math.max(0, total > 0 ? Math.min(total, seconds) : seconds);
		this.resumed = true;
		this.singleSentence = false;
		d.seek(to);
		this.time = to;
		this.syncActiveTo(to);
		this.poll();
	}

	async seekBy(delta: number): Promise<void> {
		await this.seekTo((this.driver ? this.driver.time() : this.time) + delta);
	}

	private syncActiveTo(t: number): void {
		const starts = this.view.starts;
		const ends = this.view.ends;
		if (!starts || !ends) return;
		const lines = starts.map((s, i) => ({ text: '', start: s, end: ends[i] }));
		const idx = sentenceAt(lines, t, this.activeIndex);
		if (idx !== -1 && idx !== this.activeIndex) this.setActive(idx);
	}

	setActive(index: number): void {
		this.activeIndex = index;
		this.hooks.onActiveSentence?.(index);
	}

	seekToSentence(index: number): void {
		const starts = this.view.starts;
		if (!starts || index < 0 || index >= starts.length) return;
		this.setActive(index);
		this.driver?.seek(starts[index]);
	}

	step(delta: number): void {
		const n = this.view.chunks.length;
		if (n === 0) return;
		if (delta > 0 && this.activeIndex < n - 1) this.hooks.onNextSentence?.(this.activeIndex);
		const next = Math.min(n - 1, Math.max(0, (this.activeIndex < 0 ? 0 : this.activeIndex) + delta));
		// `_goToNextSentence` / `_goToPrevSentence`: media with a transcript seeks to the sentence and plays it.
		if (this.hasMedia && this.hasTimedText) void this.tapSentence(next);
		else {
			this.setActive(next);
			if (this.ttsRunning) void this.speakFrom(next);
		}
	}

	/** `_playFromStartContinuous` (Restart Sentence in the sentence view): the active sentence again from its start, and on past its end. */
	async restartSentence(): Promise<void> {
		const index = Math.max(0, this.activeIndex);
		const starts = this.view.starts;
		if (this.hasMedia && starts) {
			if (index >= starts.length) return;
			const d = await this.ensureDriver();
			if (!d) return;
			this.resumed = true;
			this.singleSentence = false;
			this.setActive(index);
			d.seek(starts[index]);
			this.time = starts[index];
			await this.playWithResume(d);
		} else if (this.canSpeak && index < this.view.chunks.length) {
			this.ttsRunning = false;
			this.tts?.stop();
			this.setActive(index);
			await this.speakFrom(index);
		}
	}

	setRate(rate: number): void {
		this.rate = rate;
		this.driver?.setRate(rate);
	}

	// ---- text to speech ----
	private async toggleTts(): Promise<void> {
		if (this.ttsRunning) {
			this.ttsRunning = false;
			this.tts?.stop();
			this.playing = false;
			return;
		}
		await this.speakFrom(Math.max(0, this.activeIndex));
	}

	private async speakFrom(index: number): Promise<void> {
		this.ttsRunning = true;
		this.playing = true;
		this.tts ??= new (await import('./tts')).Tts();
		let i = index;
		const myRun = Symbol();
		this.currentRun = myRun;
		while (this.ttsRunning && this.currentRun === myRun && i < this.view.chunks.length) {
			this.setActive(i);
			const finished = await (this.tts as Tts).speak(this.view.chunks[i], this.view.lang, this.rate);
			if (!finished || this.currentRun !== myRun) return;
			if (this.sentenceMode) break; // sentence mode reads only the sentence on screen
			i += 1;
		}
		if (this.currentRun === myRun) {
			this.ttsRunning = false;
			this.playing = false;
			if (!this.sentenceMode) this.activeIndex = -1;
		}
	}
	private currentRun: symbol | null = null;

	/** Position to persist as the resume key. */
	get positionMs(): number {
		return Math.floor(this.time * 1000);
	}

	destroy(): void {
		if (this.timer) clearInterval(this.timer);
		if (this.ytTimer) clearTimeout(this.ytTimer);
		this.timer = null;
		this.ttsRunning = false;
		this.currentRun = null;
		this.tts?.stop();
		this.driver?.destroy();
		this.driver = null;
		this.playing = false;
	}
}
