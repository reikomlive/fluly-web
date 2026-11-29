// Port of OnboardingPreferences, GuestLevel and the age gate flag (shared_ui services/onboarding), on the same
// shared keys as Flutter Web.
import type { PrefsStore } from '../storage/prefs';

export const COMPLETION_KEY = 'onboarding_complete';
export const COMPLETED_USER_ID_KEY = 'onboarding_completed_user_id';
export const PERSONALIZATION_SAVED_USER_ID_KEY = 'onboarding_personalization_saved_user_id';
export const GUEST_LANGUAGE_CODE_KEY = 'guest_language_code';
export const GUEST_ACCESS_KEY = 'onboarding_guest_access';
export const AGE_GATE_BLOCKED_KEY = 'onboarding_age_gate_blocked';
export const guestLevelKey = (code: string) => `guest_level_${code.toLowerCase()}`;

export function markComplete(prefs: PrefsStore, userId: string): void {
	prefs.remove(PERSONALIZATION_SAVED_USER_ID_KEY);
	prefs.setString(COMPLETED_USER_ID_KEY, userId);
	prefs.setBool(COMPLETION_KEY, true);
}

/** OnboardingPreferences.isCompleteForUser (may adopt the legacy device-wide flag). */
export function isCompleteForUser(prefs: PrefsStore, userId: string, hasOnboardingLevel: boolean): boolean {
	if (prefs.getBool(COMPLETION_KEY) !== true) return false;
	const completed = prefs.getString(COMPLETED_USER_ID_KEY);
	if (completed === null || completed === '') {
		if (!hasOnboardingLevel) return false;
		prefs.setString(COMPLETED_USER_ID_KEY, userId);
		return true;
	}
	return completed === userId;
}

export function resetOnboarding(prefs: PrefsStore): void {
	for (const k of [COMPLETION_KEY, COMPLETED_USER_ID_KEY, PERSONALIZATION_SAVED_USER_ID_KEY, GUEST_LANGUAGE_CODE_KEY, GUEST_ACCESS_KEY]) prefs.remove(k);
}

export function saveGuestSetup(prefs: PrefsStore, languageCode: string, level: string): void {
	prefs.setString(guestLevelKey(languageCode), level);
	prefs.setString(GUEST_LANGUAGE_CODE_KEY, languageCode);
	prefs.setBool(GUEST_ACCESS_KEY, true);
}

export const hasGuestLanguage = (prefs: PrefsStore) => (prefs.getString(GUEST_LANGUAGE_CODE_KEY) ?? '') !== '';
export const isAgeGateBlocked = (prefs: PrefsStore) => prefs.getBool(AGE_GATE_BLOCKED_KEY) === true;

/** LevelHelper.resolveCode */
export function resolveLevelCode(raw: string | null | undefined): string {
	const labels = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
	const names: Record<string, string> = { newcomer: 'a1', elementary: 'a2', intermediate: 'b1', 'upper intermediate': 'b2', advanced: 'c1', mastery: 'c2' };
	if (!raw) return 'A1';
	const clean = raw.toLowerCase().trim();
	if (labels.includes(clean)) return clean.toUpperCase();
	const code = clean.split(/[\s\-–]/)[0];
	if (labels.includes(code)) return code.toUpperCase();
	return names[clean] ? names[clean].toUpperCase() : 'A1';
}
