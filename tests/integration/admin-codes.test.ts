import { describe, expect, it } from 'vitest';
import { promoCodeDocs } from '../../src/lib/domain/admin';
import { AUTH, PASSWORD, PATCHED, adminGet, backend, denied, signedInUser, verifyEmail, waitForSession } from './helpers';

const ADMIN = 'reikomuk@gmail.com';
async function signInAdmin(): Promise<void> {
	await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ADMIN, password: PASSWORD, returnSecureToken: true }) });
	const uid = await verifyEmail(ADMIN);
	expect(await (await backend()).signInWithEmail(ADMIN, PASSWORD)).toBe('ok');
	await waitForSession(uid);
}

// Promo code admin writes under the real rules (the same code runs in the admin Codes tab).
describe.runIf(PATCHED)('admin promo codes and reports through the real rules', () => {
	it('a signed-in person can neither list, create nor delete codes; the admin can (Flutter document shape)', async () => {
		const b = await backend();
		await signedInUser('ac-user', 'U');
		const docs = promoCodeDocs({ custom: 'AC-VIP1', count: 1, amount: 5, currency: 'USD', expiresAt: null, lifetime: true });
		expect(await denied(b.adminCreatePromoCodes(docs))).toBe('permission-denied');
		expect(await denied(b.adminListPromoCodes())).toBe('permission-denied');
		await signInAdmin();
		await b.adminCreatePromoCodes(docs);
		expect(await adminGet('promo_codes/AC-VIP1')).toMatchObject({ isClaimed: false, createdBy: 'admin', source: 'manual_admin', amount_paid: 500, currency: 'USD', manual_expires_at: null });
		expect((await b.adminListPromoCodes()).map((d) => d.id)).toContain('AC-VIP1');
		await signedInUser('ac-user2', 'U2');
		expect(await denied(b.adminDeletePromoCode('AC-VIP1'))).toBe('permission-denied');
		await signInAdmin();
		await b.adminDeletePromoCode('AC-VIP1');
		expect(await adminGet('promo_codes/AC-VIP1')).toBeNull();
	});
});
