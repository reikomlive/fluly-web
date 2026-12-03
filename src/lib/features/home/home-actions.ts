// The home's writes: switching the learning language and the level. Signed in: the same users/{uid} update as
// AuthTargetLanguageChanged / AuthLanguageLevelChanged (the app state changes first, the write follows, as Flutter's bloc does).
// Guests: the shared guest preference keys.
import { track } from '$lib/analytics/lite';
import { switchLanguageUpdate, switchLevelUpdate } from '$lib/domain/home-header';
import { guestLevelKey, resolveLevelCode, saveGuestSetup } from '$lib/domain/onboarding';
import { getBackend } from '$lib/firebase/backend';
import { session } from '$lib/state/session.svelte';
import { browserPrefs } from '$lib/storage/prefs';

export async function writeProfile(updates: Record<string, unknown>): Promise<void> {
	const user = session.user;
	const profile = session.profile;
	if (!user || !profile) return;
	session.mergeProfileDoc(updates);
	if (session.profile) session.profile = { ...session.profile, ...(updates as object) };
	try {
		await (await getBackend()).updateProfile(user.uid, updates);
	} catch {
		// Flutter queues a retry; the next profile edit rewrites the fields.
	}
}

export async function changeLanguage(code: string): Promise<void> {
	const language = code.toLowerCase();
	track('language', { detail: language });
	if (session.status === 'signed-in' && session.profile) {
		await writeProfile(switchLanguageUpdate(session.profile, language));
		return;
	}
	const prefs = browserPrefs();
	saveGuestSetup(prefs, language, prefs.getString(guestLevelKey(language)) ?? 'A1');
	session.touchPreferences();
}

/** Signed in only: guests have no level to change (Flutter's sheet does nothing for them). */
export async function changeLevel(level: string): Promise<void> {
	if (session.status !== 'signed-in' || !session.profile) return;
	const updates = switchLevelUpdate(session.profile, level);
	track('level', { detail: resolveLevelCode(level).toLowerCase() });
	await writeProfile(updates);
}
