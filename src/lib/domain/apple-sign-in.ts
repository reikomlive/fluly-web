// Apple sign-in (AuthBloc._onAppleLoginRequested), through Firebase's OAuthProvider('apple.com') in a popup.
// It needs an Apple Services ID configured in Firebase (ARCHITECTURE.md, "Apple sign-in setup"), so it is behind PUBLIC_APPLE_SIGN_IN
// (off unless the value is exactly "true") and the button is hidden while it is off.
import { newUserDoc } from './user-profile';

export const isAppleSignInEnabled = (flag: string | undefined | null): boolean => flag === 'true';

/**
 * Apple only returns the person's name on the first consent. Firebase hands it over in the additional user info
 * (`profile.name` as {firstName, lastName}); Flutter joins given and family name the same way.
 */
export function appleFullName(profile: Record<string, unknown> | null | undefined): string {
	const name = profile?.name;
	if (typeof name === 'string') return name.trim();
	if (typeof name !== 'object' || name === null) return '';
	const n = name as Record<string, unknown>;
	return [n.firstName, n.lastName]
		.filter((p): p is string => typeof p === 'string')
		.map((p) => p.trim())
		.filter((p) => p !== '')
		.join(' ');
}

/**
 * The document Flutter writes for a first Apple sign-in: a UserModel with the name left empty (it is collected and confirmed on the
 * profile screen, pre-filled from Firebase Auth when Apple supplied it), English as both languages and no target language yet.
 */
export function appleUserDoc(i: { email: string; photoUrl: string | null; createdAt: Date }): Record<string, unknown> {
	return newUserDoc({ email: i.email, displayName: '', photoUrl: i.photoUrl, createdAt: i.createdAt, languages: { nativeLanguage: 'en', currentLanguage: 'en', targetLanguages: [] } });
}
