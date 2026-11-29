import { describe, expect, it } from 'vitest';
import { PASSWORD, adminGet, backend, bareUser, denied, idTokenOf, restWrite, signedInUser, uniqueEmail, verifyEmail, waitForSession } from './helpers';

describe('sign up, sign in and the users/{uid} create rule', () => {
	it('registerWithEmail creates the account and Flutter\'s registration document, sends the verification mail and signs out', async () => {
		const b = await backend();
		const email = uniqueEmail('reg');
		expect(await b.registerWithEmail(email, PASSWORD, 'Reg Person')).toBe('ok');
		await waitForSession(null);
		const uid = await verifyEmail(email);
		const doc = await adminGet(`users/${uid}`);
		expect(doc).toMatchObject({ displayName: 'Reg Person', isPremium: false });
		expect(doc).not.toHaveProperty('email'); // private now
		expect(await adminGet(`users/${uid}/private/profile`)).toMatchObject({ email });
		expect(doc).toHaveProperty('createdAt');
	});

	it('an unverified account cannot sign in; after verification it can; a wrong password is "invalid"', async () => {
		const b = await backend();
		const email = uniqueEmail('ver');
		await b.registerWithEmail(email, PASSWORD, 'V');
		expect(await b.signInWithEmail(email, PASSWORD)).toBe('unverified');
		await verifyEmail(email);
		expect(await b.signInWithEmail(email, 'nope-nope')).toBe('invalid');
		expect(await b.signInWithEmail(email, PASSWORD)).toBe('ok');
		await b.signOut();
	});

	it('duplicate email, weak password and invalid email map to their results', async () => {
		const b = await backend();
		const email = uniqueEmail('dup');
		expect(await b.registerWithEmail(email, PASSWORD, 'A')).toBe('ok');
		expect(await b.registerWithEmail(email, PASSWORD, 'A')).toBe('email-in-use');
		expect(await b.registerWithEmail(uniqueEmail('weak'), '123', 'A')).toBe('weak-password');
		expect(await b.registerWithEmail('not-an-email', PASSWORD, 'A')).toBe('invalid-email');
	});

	it('createProfile (Google first sign-in) writes the document the create rule allows, with isPremium false', async () => {
		const b = await backend();
		const { uid, email } = await bareUser('goog');
		expect(await adminGet(`users/${uid}`)).toBeNull();
		await b.createProfile({ uid, email, displayName: 'G Person', emailVerified: true }, 'google');
		expect(await adminGet(`users/${uid}`)).toMatchObject({ isPremium: false });
		expect(await adminGet(`users/${uid}`)).not.toHaveProperty('email');
		expect(await adminGet(`users/${uid}/private/profile`)).toMatchObject({ email });
		expect(await b.getProfile(uid)).toMatchObject({ isPremium: false, email });
	});

	it('createProfile (Apple first sign-in) writes Flutter\'s Apple document: empty name, English, no target language, isPremium false', async () => {
		const b = await backend();
		const { uid, email } = await bareUser('appl');
		await b.createProfile({ uid, email, displayName: null, emailVerified: true, provider: 'apple.com' }, 'apple');
		expect(await adminGet(`users/${uid}`)).toMatchObject({ isPremium: false, displayName: '', nativeLanguage: 'en', currentLanguage: 'en', targetLanguages: [] });
		expect(await adminGet(`users/${uid}`)).not.toHaveProperty('email');
		expect(await adminGet(`users/${uid}/private/profile`)).toMatchObject({ email });
	});

	it('another account\'s document cannot be created, and Premium cannot be set when creating your own', async () => {
		const b = await backend();
		const { uid } = await signedInUser('rules');
		const other = await bareUser('other');
		// signed in as "other": creating users/{uid} of somebody else is refused
		expect(await denied(b.createProfile({ uid, email: 'x@example.com', displayName: 'X', emailVerified: true }, 'recovery'))).toBe('permission-denied');
		// the owner creating their own document as Premium is refused by the create rule (checked over REST with the owner's ID token)
		const token = await idTokenOf(other.email);
		const res = await restWrite(`users/${other.uid}`, { email: other.email, isPremium: true }, token);
		expect(res.status).toBe(403);
		const ok = await restWrite(`users/${other.uid}`, { email: other.email, isPremium: false }, token);
		expect(ok.status).toBe(200);
	});
});

describe('verification mail, password reset, token and account deletion', () => {
	it('resendVerification and resetPassword', async () => {
		const b = await backend();
		const email = uniqueEmail('mail');
		await b.registerWithEmail(email, PASSWORD, 'M');
		expect(await b.resendVerification(email, PASSWORD)).toBe('sent');
		await verifyEmail(email);
		expect(await b.resendVerification(email, PASSWORD)).toBe('verified');
		expect(await b.resetPassword(email)).toBe(true);
		await b.signOut();
	});

	it('getIdToken is a real token while signed in and null after sign out', async () => {
		const b = await backend();
		await signedInUser('tok');
		const token = await b.getIdToken();
		expect(token && token.split('.').length).toBe(3);
		await b.signOut();
		expect(await b.getIdToken()).toBeNull();
	});

	it('deleteAccount removes the Auth user only: the users/{uid} document stays (the documented backend gap)', async () => {
		const b = await backend();
		const { uid, email } = await signedInUser('del');
		expect(await b.deleteAccount()).toBe('ok');
		expect(await adminGet(`users/${uid}`)).not.toBeNull();
		expect(await b.signInWithEmail(email, PASSWORD)).toBe('invalid');
	});
});

