import { describe, expect, it, vi } from 'vitest';
import { PremiumService, parsePremiumResult } from '../../src/lib/features/premium/premium-service';

const res = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('PremiumResult.parse (premium_service.dart)', () => {
	it('a good reply with premium state', () => {
		const r = parsePremiumResult(200, JSON.stringify({ ok: true, premium: { isPremium: true, expiresAt: '2027-01-02T03:04:05.000Z', type: 'gumroad', status: 'active' } }));
		expect(r).toMatchObject({ ok: true, hasState: true, isPremium: true, type: 'gumroad', retryable: false });
		expect(r.expiresAt).toEqual(new Date('2027-01-02T03:04:05.000Z'));
	});
	it('ok without state, and null expiry means no expiry', () => {
		expect(parsePremiumResult(200, '{"ok":true}')).toMatchObject({ ok: true, hasState: false, isPremium: false });
		expect(parsePremiumResult(200, '{"ok":true,"premium":{"isPremium":true,"expiresAt":null,"type":"admin"}}')).toMatchObject({ isPremium: true, expiresAt: null });
	});
	it('final refusals (4xx but not 401) are not retryable and keep the server message; 401 and 5xx are retryable', () => {
		expect(parsePremiumResult(400, '{"ok":false,"code":"invalid_code","message":"That code is not valid."}')).toMatchObject({ ok: false, retryable: false, code: 'invalid_code', message: 'That code is not valid.' });
		expect(parsePremiumResult(401, '{"ok":false,"code":"unauthorized","message":"Sign in again."}')).toMatchObject({ retryable: true });
		expect(parsePremiumResult(503, '')).toMatchObject({ ok: false, retryable: true, message: 'Something went wrong. Please try again.' });
		expect(parsePremiumResult(200, '{"ok":false}')).toMatchObject({ ok: false });
		expect(parsePremiumResult(200, 'not json')).toMatchObject({ ok: false });
	});
});

describe('PremiumService requests', () => {
	const make = (fetchFn: typeof fetch, token: string | null = 'ID-TOKEN') => new PremiumService({ baseUrl: 'https://x.supabase.co', getToken: async () => token, fetchFn });

	it('redeem: POST /functions/v1/premium with the Firebase token and {action: "redeem", code} (trimmed)', async () => {
		const f = vi.fn(async () => res(200, { ok: true, premium: { isPremium: true, expiresAt: null, type: 'promo' } }));
		expect(await make(f as never).redeemCode('  PROMO-1 ')).toBe(true);
		const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://x.supabase.co/functions/v1/premium');
		expect(init.method).toBe('POST');
		expect(init.headers).toEqual({ Authorization: 'Bearer ID-TOKEN', 'Content-Type': 'application/json' });
		expect(JSON.parse(init.body as string)).toEqual({ action: 'redeem', code: 'PROMO-1' });
	});
	it('redeem throws the server message when refused', async () => {
		const f = async () => res(400, { ok: false, code: 'used', message: 'This code was already used.' });
		await expect(make(f as never).redeemCode('X')).rejects.toThrow('This code was already used.');
	});
	it('refresh sends {action: "refresh"}', async () => {
		const f = vi.fn(async () => res(200, { ok: true }));
		await make(f as never).refresh();
		expect(JSON.parse(((f.mock.calls[0] as unknown as [string, RequestInit])[1].body) as string)).toEqual({ action: 'refresh' });
	});
	it('no token: asks to sign in again without calling the server; a network error is retryable', async () => {
		const f = vi.fn();
		expect(await make(f as never, null).refresh()).toMatchObject({ ok: false, retryable: true, code: 'unauthorized', message: 'Please sign in again.' });
		expect(f).not.toHaveBeenCalled();
		const down = async () => {
			throw new Error('offline');
		};
		expect(await make(down as never).refresh()).toMatchObject({ ok: false, retryable: true, code: 'network' });
	});
});
