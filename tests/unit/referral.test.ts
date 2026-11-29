import { describe, expect, it, vi } from 'vitest';
import { ReferralService, outcomeFromReply } from '../../src/lib/features/referral/referral-service';
import { decideRedirect } from '../../src/lib/domain/routing';

const res = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('outcomeFromReply (ReferralService.redeem)', () => {
	it('maps every reason of referral_core.ts the way Flutter does', () => {
		expect(outcomeFromReply({ ok: true, coins: 50 })).toBe('success');
		expect(outcomeFromReply({ ok: false, reason: 'invalid' })).toBe('invalid');
		expect(outcomeFromReply({ ok: false, reason: 'self' })).toBe('own');
		expect(outcomeFromReply({ ok: false, reason: 'too_old' })).toBe('tooOld');
		expect(outcomeFromReply({ ok: false, reason: 'already' })).toBe('already');
		expect(outcomeFromReply({ ok: false, reason: 'limit' })).toBe('limit');
	});
	it('anything else is an error', () => {
		for (const body of [{ ok: false, reason: 'unauthorized' }, { ok: false, reason: 'server_error' }, { ok: false }, {}, null, [], 'x', { ok: 'true' }]) expect(outcomeFromReply(body)).toBe('error');
	});
});

describe('ReferralService requests', () => {
	const make = (fetchFn: unknown, token: string | null = 'ID-TOKEN') => new ReferralService({ baseUrl: 'https://x.supabase.co', getToken: async () => token, fetchFn: fetchFn as typeof fetch });

	it('code: POST /functions/v1/referral with only the Firebase token and {action: "code"}, no Supabase key', async () => {
		const f = vi.fn(async () => res(200, { ok: true, code: 'ABCD2345' }));
		expect(await make(f).myCode()).toBe('ABCD2345');
		const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://x.supabase.co/functions/v1/referral');
		expect(init.method).toBe('POST');
		expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer ID-TOKEN' });
		expect(JSON.parse(init.body as string)).toEqual({ action: 'code' });
	});
	it('code: null when the function says not ok or sends no string; a 401 body is not a code', async () => {
		expect(await make(async () => res(401, { ok: false, reason: 'unauthorized' })).myCode()).toBeNull();
		expect(await make(async () => res(200, { ok: true, code: 5 })).myCode()).toBeNull();
	});
	it('code: throws without a token (nothing is sent) and on a network failure, like Flutter, so the page can say it could not load', async () => {
		const f = vi.fn();
		await expect(make(f, null).myCode()).rejects.toThrow('Not signed in');
		expect(f).not.toHaveBeenCalled();
		await expect(make(async () => { throw new Error('offline'); }).myCode()).rejects.toThrow();
		await expect(make(async () => res(200, 'not json')).myCode()).rejects.toThrow();
	});
	it('redeem: sends {action: "redeem", code} and returns the outcome', async () => {
		const f = vi.fn(async () => res(200, { ok: false, reason: 'too_old' }));
		expect(await make(f).redeem('abcd2345')).toBe('tooOld');
		expect(JSON.parse(((f.mock.calls[0] as unknown as [string, RequestInit])[1].body) as string)).toEqual({ action: 'redeem', code: 'abcd2345' });
	});
	it('redeem: never throws; no token, a network error and an unreadable reply are all "error"', async () => {
		expect(await make(vi.fn(), null).redeem('X')).toBe('error');
		expect(await make(async () => { throw new Error('offline'); }).redeem('X')).toBe('error');
		expect(await make(async () => res(502, '<html>')).redeem('X')).toBe('error');
		expect(await make(async () => res(500, { ok: false, reason: 'server_error' })).redeem('X')).toBe('error');
	});
});

describe('no route redirects to the Flutter app any more', () => {
	it('decideRedirect never asks for an external destination', () => {
		const paths = ['/home', '/library', '/profile', '/invite', '/premium', '/login', '/welcome', '/onboarding', '/admin', '/speak', '/vocabulary'];
		for (const status of ['guest', 'signed-in'] as const)
			for (const onboardingComplete of [true, false])
				for (const path of paths) expect(decideRedirect({ path, search: '', status, onboardingComplete, hasGuestLanguage: true, pendingRoom: null, wasLoggedIn: false })).not.toHaveProperty('external');
	});
});
