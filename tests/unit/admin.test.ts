import { describe, expect, it } from 'vitest';
import { isAdmin, parsePromo, promoCodeDocs } from '../../src/lib/domain/admin';
import { parsePremiumResult } from '../../src/lib/features/premium/premium-client';

describe('admin', () => {
	it('only the listed email', () => {
		expect(isAdmin('reikomuk@gmail.com')).toBe(true);
		expect(isAdmin('REIKOMUK@gmail.com')).toBe(false);
		expect(isAdmin(null)).toBe(false);
	});
	it('promo codes have the keys Flutter writes; a custom code only for one; amount in cents', () => {
		const now = new Date('2026-03-01T00:00:00Z');
		const [one] = promoCodeDocs({ custom: ' VIP1 ', count: 1, amount: 19.5, currency: 'USD', expiresAt: new Date('2026-04-01T00:00:00Z'), lifetime: false, now });
		expect(one.id).toBe('VIP1');
		expect(one.data).toEqual({ isClaimed: false, createdAt: { $serverTimestamp: true }, createdBy: 'admin', claimedBy: null, source: 'manual_admin', amount_paid: 1950, currency: 'USD', purchased_at: '2026-03-01T00:00:00.000Z', manual_expires_at: '2026-04-01T00:00:00.000Z' });
		const many = promoCodeDocs({ custom: 'IGNORED', count: 3, amount: 0, currency: 'EUR', expiresAt: null, lifetime: true, now, rng: () => 0 });
		expect(many.map((m) => m.id)).toEqual(['PRO-AAAA', 'PRO-AAAA', 'PRO-AAAA']);
		expect(many[0].data.manual_expires_at).toBeNull();
		expect(parsePromo('X', { amount_paid: 1950, isClaimed: true, claimedBy: 'u', manual_expires_at: '2026-04-01T00:00:00.000Z' })).toMatchObject({ amount: "19.5", isClaimed: true, claimedBy: 'u' });
	});
	it('premium result parsing like PremiumResult.parse', () => {
		expect(parsePremiumResult(200, { ok: true, premium: { isPremium: true } })).toEqual({ ok: true, isPremium: true });
		expect(parsePremiumResult(200, { ok: true })).toEqual({ ok: true });
		expect(parsePremiumResult(403, { ok: false, message: 'Not allowed' })).toEqual({ ok: false, message: 'Not allowed' });
		expect(parsePremiumResult(200, null)).toEqual({ ok: false, message: 'Something went wrong. Please try again.' });
	});
});

import { parseLeaderboardUser, parseXpInput } from '../../src/lib/domain/admin';

describe('admin leaderboard tab', () => {
	it('reads a row the way leaderboard_tab.dart does, with its defaults', () => {
		expect(parseLeaderboardUser('u1', { displayName: 'Ana', email: 'a@b.c', xp: 410.9, isPremium: true, streakDays: 7, totalListeningMinutes: 90, lessonsCompleted: 12, currentLanguage: 'fr', languageLevels: { fr: 'B1' } })).toEqual({ id: 'u1', displayName: 'Ana', email: 'a@b.c', xp: 410, isPremium: true, streakDays: 7, listeningMinutes: 90, lessonsCompleted: 12, currentLanguage: 'fr', level: 'B1' });
		expect(parseLeaderboardUser('u2', {})).toEqual({ id: 'u2', displayName: 'Unknown', email: '', xp: 0, isPremium: false, streakDays: 0, listeningMinutes: 0, lessonsCompleted: 0, currentLanguage: '--', level: 'A1' });
		expect(parseLeaderboardUser('u3', { xp: 'lots', isPremium: 'yes', currentLanguage: 'de', languageLevels: { fr: 'B1' } })).toMatchObject({ xp: 0, isPremium: false, level: 'A1' });
	});
	it('the XP dialog: a whole number, anything else is 0, never negative', () => {
		expect(parseXpInput('250')).toBe(250);
		expect(parseXpInput(' 0 ')).toBe(0);
		expect(parseXpInput('+7')).toBe(7);
		expect(parseXpInput('-5')).toBe(0);
		expect(parseXpInput('12.5')).toBe(0);
		expect(parseXpInput('abc')).toBe(0);
		expect(parseXpInput('')).toBe(0);
		expect(parseXpInput('99999999999999999999')).toBe(0);
	});
});
