// Sign-in popups. A browser only lets a page open a popup shortly after the tap that asked for it (Safari: about a second), so
// awaiting the Auth SDK download after the tap can get auth/popup-blocked. `warm()` loads the SDK ahead (when a sign-in dialog or page
// opens); once loaded, `run` calls signInWithPopup synchronously, in the click's own task. When it was not loaded yet, `run` still
// tries after the download, and a refusal comes back as 'blocked' so the person can allow pop-ups and tap again (by then it is loaded).

export type PopupOutcome = 'cancelled' | 'blocked' | 'error';

export function popupOutcome(e: unknown): PopupOutcome {
	const code = (e as { code?: string } | null)?.code ?? '';
	if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'cancelled';
	return code === 'auth/popup-blocked' ? 'blocked' : 'error';
}

export function createPopupSignIn<Auth, Mod extends { signInWithPopup(auth: Auth, provider: never): Promise<unknown> }>(
	load: () => Promise<{ auth: Auth; a: Mod }>
) {
	let loaded: { auth: Auth; a: Mod } | null = null;
	let loading: Promise<{ auth: Auth; a: Mod }> | null = null;
	const ensure = () => (loading ??= load().then((l) => (loaded = l), (e) => ((loading = null), Promise.reject(e))));
	return {
		/** Starts loading the SDK. Safe to call repeatedly. */
		warm(): void {
			if (!loaded) void ensure().catch(() => undefined);
		},
		async run<P>(provider: (a: Mod) => P): Promise<{ result: 'ok'; cred: Awaited<ReturnType<Mod['signInWithPopup']>>; a: Mod } | { result: PopupOutcome }> {
			try {
				const { auth, a } = loaded ?? (await ensure());
				// No await between the tap and this call when the SDK is loaded.
				const cred = (await a.signInWithPopup(auth, provider(a) as never)) as Awaited<ReturnType<Mod['signInWithPopup']>>;
				return { result: 'ok', cred, a };
			} catch (e) {
				return { result: popupOutcome(e) };
			}
		}
	};
}
