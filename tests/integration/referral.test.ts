// The Supabase `referral` function and its Firestore data (backend-patches/README.md, "referral function").
//  - The web client (ReferralService) talks to the REAL function logic: apps/fluly/supabase/functions/_shared/referral_core.ts is imported from the
//    monorepo (FLULY_FUNCTIONS) and runs against the emulator. Replaced: the HTTP shell (the uid comes from the emulator's unsigned ID token
//    instead of jose's signature check) and the Firestore adapter (REST reads and writes as owner, instead of the service account).
//  - Not covered: the atomic `commitReferral` transaction (it only runs against production Firestore REST; the adapter here does the same
//    writes one after the other) and the deployed function itself.
//  - The new account is created by the web's own registration (real-backend), so the test shows a web sign-up can redeem a code (createdAt is written).
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { ReferralService } from '../../src/lib/features/referral/referral-service';
import { REST, adminGet, adminSet, backend, idTokenOf, restWrite, signedInUser } from './helpers';

const FN = process.env.FLULY_FUNCTIONS ?? '/Users/mac/projects/fluly_codebase/apps/fluly/supabase/functions';
const HAVE_FN = existsSync(`${FN}/_shared/referral_core.ts`);

type Core = {
	getOrCreateCode(store: unknown, uid: string): Promise<string>;
	redeemCode(store: unknown, uid: string, code: unknown): Promise<unknown>;
	MAX_REFERRALS_PER_USER: number;
};
let core: Promise<Core> | null = null;
const loadCore = () => (core ??= import(/* @vite-ignore */ `${FN}/_shared/referral_core.ts`) as Promise<Core>);

// The function's Firestore adapter decodes a timestamp as a Date; the web decoder used by adminGet gives {seconds, nanoseconds}.
const asDate = (v: unknown): unknown => (v && typeof v === 'object' && 'seconds' in v ? new Date(Number((v as { seconds: number }).seconds) * 1000) : v);
// adminSet replaces the whole document; the function's writes only touch the fields they name, so the adapter masks them.
const enc = (v: unknown): Record<string, unknown> =>
	v instanceof Date ? { timestampValue: v.toISOString() } : typeof v === 'string' ? { stringValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { mapValue: { fields: Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, enc(x)])) } };
const merge = async (path: string, data: Record<string, unknown>) => {
	const mask = Object.keys(data).map((k) => `updateMask.fieldPaths=${k}`).join('&');
	const res = await fetch(`${REST}/${path}?${mask}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, x]) => [k, enc(x)])) }) });
	if (!res.ok) throw new Error(`merge ${path}: ${res.status}`);
};
const store = {
	getUser: async (uid: string) => {
		const d = await adminGet(`users/${uid}`);
		return d ? { ...d, createdAt: asDate(d.createdAt) } : null;
	},
	getCode: (code: string) => adminGet(`referralCodes/${code}`),
	createCode: async (code: string, uid: string) => {
		if (await adminGet(`referralCodes/${code}`)) return false;
		await merge(`referralCodes/${code}`, { uid, createdAt: new Date() });
		return true;
	},
	setUserCode: (uid: string, code: string) => merge(`users/${uid}`, { referralCode: code }),
	redeem: async (invitee: string, inviter: string, code: string, coins: number) => {
		if (await adminGet(`referralRedemptions/${invitee}`)) return false;
		await merge(`referralRedemptions/${invitee}`, { inviter, code, createdAt: new Date() });
		const coinsOf = async (uid: string) => Number(((await adminGet(`users/${uid}`))?.wallet as { coins?: number } | undefined)?.coins ?? 0);
		await merge(`users/${invitee}`, { wallet: { coins: (await coinsOf(invitee)) + coins } });
		const inviterDoc = await adminGet(`users/${inviter}`);
		await merge(`users/${inviter}`, { wallet: { coins: (await coinsOf(inviter)) + coins }, referralCount: Number(inviterDoc?.referralCount ?? 0) + 1 });
		return true;
	}
};

const uidOf = (token: string): string | null => {
	try {
		const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sub?: string; aud?: string };
		return p.aud === 'demo-fluly' && p.sub ? p.sub : null;
	} catch {
		return null;
	}
};

/** Stands in for https://<project>.supabase.co/functions/v1/referral (index.ts without jose and without the service account). */
function referralServer() {
	const requests: Array<{ headers: Record<string, string>; body: Record<string, unknown> }> = [];
	const fetchFn = (async (url: string, init: RequestInit) => {
		expect(url).toBe('https://supabase.test/functions/v1/referral');
		const headers = init.headers as Record<string, string>;
		const auth = String(headers.Authorization ?? '');
		const uid = auth.startsWith('Bearer ') ? uidOf(auth.slice(7)) : null;
		if (!uid) return new Response(JSON.stringify({ ok: false, reason: 'unauthorized' }), { status: 401 });
		const body = JSON.parse(String(init.body)) as Record<string, unknown>;
		requests.push({ headers, body });
		const c = await loadCore();
		if (body.action === 'code') return new Response(JSON.stringify({ ok: true, code: await c.getOrCreateCode(store, uid) }));
		if (body.action === 'redeem') return new Response(JSON.stringify(await c.redeemCode(store, uid, body.code)));
		return new Response(JSON.stringify({ ok: false, reason: 'bad_request' }), { status: 400 });
	}) as unknown as typeof fetch;
	const service = new ReferralService({ baseUrl: 'https://supabase.test', getToken: async () => (await backend()).getIdToken(), fetchFn });
	return { service, requests };
}

describe.skipIf(!HAVE_FN)('referral function: the web client against the real referral_core', () => {
	it('gives a signed-in person a stable 8 character code, stored in referralCodes and on the user document', async () => {
		const { uid } = await signedInUser('refa');
		const { service, requests } = referralServer();
		const code = await service.myCode();
		expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
		expect(await service.myCode()).toBe(code);
		expect(await adminGet(`referralCodes/${code}`)).toMatchObject({ uid });
		expect(await adminGet(`users/${uid}`)).toMatchObject({ referralCode: code });
		expect(requests[0].body).toEqual({ action: 'code' });
		expect(Object.keys(requests[0].headers).sort()).toEqual(['Authorization', 'Content-Type']);
	});

	it('a brand-new web account can apply a friend code: both wallets get 50 and the inviter count goes up, once', async () => {
		const inviter = await signedInUser('refi');
		await merge(`users/${inviter.uid}`, { wallet: { coins: 10 } });
		const code = (await referralServer().service.myCode())!;
		const invitee = await signedInUser('refn'); // signed in as the invitee now
		const { service } = referralServer();
		expect(await service.redeem(` ${code.toLowerCase()} `)).toBe('success'); // typed lower case with spaces: normalised by the function
		expect((await adminGet(`users/${invitee.uid}`))?.wallet).toMatchObject({ coins: 50 });
		expect(await adminGet(`users/${inviter.uid}`)).toMatchObject({ wallet: { coins: 60 }, referralCount: 1 });
		expect(await adminGet(`referralRedemptions/${invitee.uid}`)).toMatchObject({ inviter: inviter.uid, code });
		expect(await service.redeem(code)).toBe('already');
		expect((await adminGet(`users/${invitee.uid}`))?.wallet).toMatchObject({ coins: 50 });
	});

	it('refusals: unknown code, own code, account older than 14 days, inviter at the limit', async () => {
		const owner = await signedInUser('refo');
		const c = await loadCore();
		const code = (await referralServer().service.myCode())!;
		expect(await referralServer().service.redeem(code)).toBe('own');
		expect(await referralServer().service.redeem('NOSUCHCD')).toBe('invalid');
		expect(await referralServer().service.redeem('   ')).toBe('invalid');

		await signedInUser('refold');
		const old = referralServer().service;
		const me = uidOf((await (await backend()).getIdToken())!)!;
		await merge(`users/${me}`, { createdAt: new Date(Date.now() - 20 * 86_400_000) });
		expect(await old.redeem(code)).toBe('tooOld');

		await merge(`users/${owner.uid}`, { referralCount: c.MAX_REFERRALS_PER_USER });
		await signedInUser('refnew');
		expect(await referralServer().service.redeem(code)).toBe('limit');
	});

	it('without a token nothing is sent; a 401 from the function is an error, not a code', async () => {
		await (await backend()).signOut();
		const { service, requests } = referralServer();
		await expect(service.myCode()).rejects.toThrow('Not signed in');
		expect(await service.redeem('ABCDEFGH')).toBe('error');
		expect(requests).toEqual([]);
	});
});

describe('referral data under the Firestore rules', () => {
	it('a signed-in client can neither read nor write referralCodes or referralRedemptions (only the function can)', async () => {
		const { uid, email } = await signedInUser('refr');
		await adminSet('referralCodes/TESTCODE', { uid });
		await adminSet(`referralRedemptions/${uid}`, { inviter: 'x', code: 'TESTCODE' });
		const token = await idTokenOf(email);
		for (const path of ['referralCodes/TESTCODE', `referralRedemptions/${uid}`]) {
			expect((await fetch(`${REST}/${path}`, { headers: { Authorization: `Bearer ${token}` } })).status, `read ${path}`).toBe(403);
			expect((await restWrite(path, { uid }, token)).status, `write ${path}`).toBe(403);
		}
	});

	it('documents the hole the wallet lock closes: without backend-patches/firestore-wallet-lock.patch the owner can write referralCount and referralCode', async () => {
		const { uid, email } = await signedInUser('refh');
		const token = await idTokenOf(email);
		const mask = ['referralCount', 'referralCode'].map((m) => `updateMask.fieldPaths=${m}`).join('&');
		const status = (await fetch(`${REST}/users/${uid}?${mask}`, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ fields: { referralCount: { integerValue: '0' }, referralCode: { stringValue: 'MINE1234' } } }) })).status;
		expect(status).toBe(process.env.WALLET_LOCK_PATCHED === '1' ? 403 : 200);
	});
});
