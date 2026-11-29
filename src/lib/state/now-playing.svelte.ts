// Global now-playing state (port of AudioGlobalManager's cross-route behaviour). A lesson view hands its playback
// controller over when the person navigates away while audio is playing; the bar in the (app) layout then controls it,
// and the lesson view takes it back when the same lesson is opened again. Browser only.
import type { LessonView } from '../domain/lesson-view';
import type { PlaybackController } from '../features/playback/playback.svelte';

class NowPlaying {
	controller = $state<PlaybackController | null>(null);
	view = $state<LessonView | null>(null);
	// Saves the resume position. Supplied by the lesson view that hands the audio over, so this module stays tiny
	// (the (app) layout imports it on every page, including first loads of lesson pages).
	private persistFn: (() => void) | null = null;

	get active(): boolean {
		return this.controller !== null;
	}

	/** Called by a lesson view that is going away. Returns true when it took over (playback must not be destroyed). */
	adopt(controller: PlaybackController, persist: () => void): boolean {
		if (!controller.survivesNavigation) return false;
		this.release(false);
		controller.setHooks({
			getResumeMs: () => null,
			mediaContainer: () => null,
			isWide: () => false
		});
		this.controller = controller;
		this.view = controller.view;
		this.persistFn = persist;
		return true;
	}

	/** A lesson view asks for its own audio back (same lesson reopened). */
	reclaim(lessonId: string): PlaybackController | null {
		if (!this.controller || this.controller.view.id !== lessonId) return null;
		const c = this.controller;
		this.controller = null;
		this.view = null;
		return c;
	}

	/** Another lesson with its own media starts: the old audio stops. */
	stopForOtherLesson(lessonId: string): void {
		if (this.controller && this.controller.view.id !== lessonId) this.close();
	}

	toggle(): void {
		void this.controller?.toggle();
	}

	persist(): void {
		this.persistFn?.();
	}

	private release(save: boolean): void {
		if (save) this.persist();
		this.controller?.destroy();
		this.controller = null;
		this.view = null;
		this.persistFn = null;
	}

	close(): void {
		this.release(true);
	}
}

export const nowPlaying = new NowPlaying();
