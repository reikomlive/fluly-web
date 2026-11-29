// Registers /service-worker.js. The caller waits until the page has loaded and a quiet period has passed (precaching must not compete with the first load),
// and reports a waiting new version so the page can offer "Reload to update". The page asks the waiting worker to take over
// only when the person agrees: a new version never replaces the old one in the middle of a lesson.
export interface UpdateHandle {
	apply(): void;
}

export function registerServiceWorker(onUpdate: (h: UpdateHandle) => void): void {
	if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
	void register(onUpdate);
}

async function register(onUpdate: (h: UpdateHandle) => void): Promise<void> {
	try {
		const reg = await navigator.serviceWorker.register('/service-worker.js', { scope: '/' });
		const offer = (worker: ServiceWorker) => {
			let reloading = false;
			onUpdate({
				apply() {
					navigator.serviceWorker.addEventListener('controllerchange', () => {
						if (reloading) return;
						reloading = true;
						location.reload();
					});
					worker.postMessage({ type: 'SKIP_WAITING' });
				}
			});
		};
		// A first install is not an update: only offer when a worker already controls the page.
		if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
		reg.addEventListener('updatefound', () => {
			const w = reg.installing;
			w?.addEventListener('statechange', () => {
				if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
			});
		});
		if (import.meta.env.MODE === 'e2e') (window as unknown as { __flulySw?: ServiceWorkerRegistration }).__flulySw = reg;
		void reg.update().catch(() => undefined);
	} catch {
		// blocked (private mode, blocked site data): the site works without it
	}
}
