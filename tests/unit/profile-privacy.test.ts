import { describe, expect, it } from 'vitest';
import { newUserDoc } from '../../src/lib/domain/user-profile';
import { geo, overlayPrivate, snap, splitProfileFields } from '../../src/lib/domain/profile-privacy';

describe('profile privacy', () => {
	it('snaps to a 0.2 degree grid', () => {
		expect(snap(48.8566)).toBe(48.8);
		expect(snap(2.3522)).toBe(2.4);
		expect(snap(-33.9)).toBe(-33.8); // Math.round rounds the half toward +infinity
		expect(snap(-0.09)).toBe(0);
		expect(snap(10.1)).toBe(10.2);
		expect(snap(0.3)).toBe(0.4);
	});
	it('email, birth date, city, location and payout settings go to the private document; the rest stays public', () => {
		const s = splitProfileFields({ displayName: 'Ana', bio: 'hi', email: 'a@b.c', birthDate: { $timestamp: '2000-01-01T00:00:00.000Z' }, city: 'Paris', payoutSettings: { iban: 'x' } });
		expect(s.public).toEqual({ displayName: 'Ana', bio: 'hi' });
		expect(s.private).toEqual({ email: 'a@b.c', birthDate: { $timestamp: '2000-01-01T00:00:00.000Z' }, city: 'Paris', payoutSettings: { iban: 'x' } });
	});
	it('a location also writes the coarse one, and clearing it clears both', () => {
		const s = splitProfileFields({ location: { lat: 48.8566, lng: 2.3522 } });
		expect(s.private.location).toEqual(geo(48.8566, 2.3522));
		expect(s.public).toEqual({ coarseLocation: geo(48.8, 2.4) });
		expect(splitProfileFields({ location: null })).toEqual({ public: { coarseLocation: null }, private: { location: null } });
	});
	it('a new profile has none of the private keys in the public document, and only the email in the private one', () => {
		const doc = newUserDoc({ email: 'a@b.c', displayName: 'Ana', createdAt: new Date('2026-01-01') });
		const s = splitProfileFields(doc, true);
		for (const k of ['email', 'birthDate', 'location', 'city', 'payoutSettings']) expect(s.public).not.toHaveProperty(k);
		expect(s.private).toEqual({ email: 'a@b.c' });
		expect(s.public.displayName).toBe('Ana');
	});
	it('own profile: private values first, legacy public fields as the fallback', () => {
		expect(overlayPrivate({ email: 'old@x', city: 'Old', displayName: 'A' }, { email: 'new@x' })).toEqual({ email: 'new@x', city: 'Old', displayName: 'A' });
		expect(overlayPrivate({ email: 'old@x' }, null)).toEqual({ email: 'old@x' });
	});
});
