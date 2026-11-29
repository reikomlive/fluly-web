/**
 * The interactive reader (playback, word taps, auth) is a separate chunk. It loads on the first sign of
 * interaction (or Play), so the first paint ships only the framework runtime and the server-rendered text
 * (plan 8.1 budget: initial JS <= 60 KB gzip). `idleMs` adds an idle trigger; pass null for none.
 */
export function loadReaderOnDemand(load: () => void, idleMs: number | null = null): () => void {
	let done = false;
	const events = ['pointerdown', 'keydown', 'touchstart', 'focusin'] as const;
	const fire = () => {
		if (done) return;
		done = true;
		cleanup();
		load();
	};
	const timer = idleMs === null ? null : setTimeout(fire, idleMs);
	function cleanup() {
		if (timer !== null) clearTimeout(timer);
		for (const e of events) document.removeEventListener(e, fire, true);
	}
	for (const e of events) document.addEventListener(e, fire, { capture: true, passive: true });
	// An interaction that happened before hydration finished (focus already moved) must not be lost.
	if (document.activeElement && document.activeElement !== document.body) queueMicrotask(fire);
	return cleanup;
}

/** Is there a saved resume position for this lesson (any account or guest)? Reads the shared Flutter key layout. */
export function hasResumeFor(lessonId: string): boolean {
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			if (key?.startsWith('flutter.lesson_resume_v1:') && (localStorage.getItem(key) ?? '').includes(JSON.stringify(lessonId))) return true;
		}
	} catch {
		// no storage: no resume
	}
	return false;
}
