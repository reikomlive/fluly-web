import { describe, expect, it } from 'vitest';
import { appleFullName, appleUserDoc, isAppleSignInEnabled } from '../../src/lib/domain/apple-sign-in';
import { passesUserCreateRule } from '../../src/lib/domain/user-profile';

describe('Apple sign-in flag and profile', () => {
	it('is off unless the value is exactly "true"', () => {
		for (const v of [undefined, null, '', 'false', '1', 'TRUE', 'yes', ' true']) expect(isAppleSignInEnabled(v)).toBe(false);
		expect(isAppleSignInEnabled('true')).toBe(true);
	});
	it('joins the given and family name Apple sends once, like AuthBloc', () => {
		expect(appleFullName({ name: { firstName: ' Ana ', lastName: 'Silva' } })).toBe('Ana Silva');
		expect(appleFullName({ name: { firstName: 'Ana' } })).toBe('Ana');
		expect(appleFullName({ name: ' Ana Silva ' })).toBe('Ana Silva');
		expect(appleFullName({ name: { firstName: '', lastName: ' ' } })).toBe('');
		expect(appleFullName({})).toBe('');
		expect(appleFullName(null)).toBe('');
	});
	it('writes the UserModel Flutter writes: empty name, English, no target language, not Premium, allowed by the create rule', () => {
		const doc = appleUserDoc({ email: 'a@privaterelay.appleid.com', photoUrl: null, createdAt: new Date() });
		expect(doc).toMatchObject({ displayName: '', nativeLanguage: 'en', currentLanguage: 'en', targetLanguages: [], languageLevels: {}, isPremium: false, xp: 0 });
		expect(passesUserCreateRule(doc)).toBe(true);
	});
});
