import { getBackend } from '$lib/firebase/backend';
import { track } from '$lib/analytics/lite';
import { session } from '$lib/state/session.svelte';
import { browserPrefs } from '$lib/storage/prefs';
import { readDate } from '$lib/domain/streak-sync';
import { StreakTracker, type StreakUser } from './streak-tracker';
import { env } from '$env/dynamic/public';
import { PUBLIC_SUPABASE_URL } from '$env/static/public';
import { createWalletClient, isWalletFunctionEnabled } from '$lib/features/wallet/wallet-client';

let tracker: StreakTracker | null = null;

export function getStreakTracker(): StreakTracker {
	tracker ??= new StreakTracker({
		prefs: browserPrefs(),
		backend: getBackend,
		// RetentionAnalytics.record(vocabularyReviewed | practiceCompleted | learning) for non-lesson activities
		onRecorded: (activity) => track(activity === 'flashcardReview' ? 'vocabularyReviewed' : activity === 'pronunciationPractice' ? 'practiceCompleted' : 'learning'),
		// backend-patches/README.md, "wallet function": coins change only on the server once this is on.
		wallet: isWalletFunctionEnabled(env.PUBLIC_WALLET_FUNCTION) ? createWalletClient({ baseUrl: PUBLIC_SUPABASE_URL, getToken: async () => (await getBackend()).getIdToken() }) : null,
		onCoins: (coins) => {
			const wallet = (session.profile?.doc.wallet as Record<string, unknown> | undefined) ?? {};
			session.mergeProfileDoc({ wallet: { ...wallet, coins } });
		}
	});
	return tracker;
}

/** The signed-in person as the tracker needs them (users/{uid}.streakDays and lastLoginDate as last read), or null for guests. */
export function currentStreakUser(): StreakUser | null {
	const u = session.user;
	if (!u) return null;
	const doc = session.profile?.doc ?? {};
	return { uid: u.uid, streakDays: typeof doc.streakDays === 'number' ? Math.trunc(doc.streakDays) : 0, lastLoginDate: readDate(doc.lastLoginDate) };
}
