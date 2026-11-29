// The wallet function and the wallet rules lock (backend-patches/README.md, "wallet function").
//  - The web client with PUBLIC_WALLET_FUNCTION on talks to the REAL function code: apps/fluly/supabase/functions/_shared/wallet_core.ts and
//    firestore_tx.ts are imported from the monorepo (FLULY_FUNCTIONS) and run against the emulator with the service-account token ("owner").
//    Only the HTTP shell is replaced: the uid comes from the emulator's (unsigned) ID token instead of jose's signature check.
//  - Default run: the current rules, where the owner can still write any balance (the hole is asserted).
//  - WALLET_LOCK=1 npm run test:integration: backend-patches/firestore-wallet-lock.patch applied to the copy; every coin write by a client
//    is refused, new accounts still start (also in Flutter's exact shape), and admins keep their access.
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import golden from '../unit/fixtures/streak-repair-golden.json';
import { StreakTracker } from '../../src/lib/features/streak/streak-tracker';
import { createWalletClient } from '../../src/lib/features/wallet/wallet-client';
import { MemoryPrefs } from '../../src/lib/storage/prefs';
import { planStreakSync } from '../../src/lib/domain/streak-sync';
import { activityFromMap } from '../../src/lib/domain/streak';
import { AUTH, FS, REST, adminGet, adminList, adminSet, backend, denied, signedInUser } from './helpers';

const LOCKED = process.env.WALLET_LOCK_PATCHED === '1';
const FN = process.env.FLULY_FUNCTIONS ?? '/Users/mac/projects/fluly_codebase/apps/fluly/supabase/functions';
const HAVE_FN = existsSync(`${FN}/_shared/wallet_core.ts`);
const G = golden as unknown as Record<string, any>;

// ---- the function, without its HTTP shell -------------------------------------------------------------------------
type Core = {
	streakRepair(d: unknown, uid: string, i: unknown): Promise<unknown>;
	claimStreakCoins(d: unknown, uid: string): Promise<unknown>;
};
let corePromise: Promise<{ core: Core; deps: { db: unknown } }> | null = null;
const loadCore = () =>
	(corePromise ??= (async () => {
		const core = (await import(/* @vite-ignore */ `${FN}/_shared/wallet_core.ts`)) as Core;
		const { FirestoreTx } = (await import(/* @vite-ignore */ `${FN}/_shared/firestore_tx.ts`)) as { FirestoreTx: new (...a: unknown[]) => unknown };
		return { core, deps: { db: new FirestoreTx('demo-fluly', async () => 'owner', fetch, `http://${FS}`) } };
	})());

const uidOf = (token: string): string | null => {
	try {
		const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { sub?: string; aud?: string };
		return p.aud === 'demo-fluly' && p.sub ? p.sub : null;
	} catch {
		return null;
	}
};

/** Stands in for https://<project>.supabase.co/functions/v1/wallet. Records the requests the client sends. */
function walletServer() {
	const requests: Array<Record<string, unknown>> = [];
	const fetchFn = (async (url: string, init: RequestInit) => {
		expect(url).toBe('https://supabase.test/functions/v1/wallet');
		const auth = String((init.headers as Record<string, string>).Authorization ?? '');
		const uid = auth.startsWith('Bearer ') ? uidOf(auth.slice(7)) : null;
		if (!uid) return new Response(JSON.stringify({ ok: false, code: 'unauthorized' }), { status: 401 });
		const body = JSON.parse(String(init.body)) as Record<string, unknown>;
		requests.push(body);
		const { core, deps } = await loadCore();
		const out = body.action === 'streak_repair' ? await core.streakRepair(deps, uid, body) : body.action === 'streak_claim' ? await core.claimStreakCoins(deps, uid) : { ok: false, code: 'bad_request' };
		return new Response(JSON.stringify(out), { status: 200 });
	}) as unknown as typeof fetch;
	const wallet = createWalletClient({ baseUrl: 'https://supabase.test', getToken: async () => (await backend()).getIdToken(), fetchFn });
	return { wallet, requests };
}

// ---- raw client writes (REST with the person's own ID token, so the rules apply exactly as to the SDKs) -------------------
type Fields = Record<string, unknown>;
const signUp = async (email: string): Promise<{ uid: string; token: string }> => {
	const r = (await (await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }) })).json()) as { localId: string; idToken: string };
	return { uid: r.localId, token: r.idToken };
};
const asUser = async (token: string, method: string, path: string, body: unknown): Promise<number> => (await fetch(`${REST}/${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })).status;
const patchFields = (token: string, docPath: string, fields: Fields, mask: string[]) =>
	asUser(token, 'PATCH', `${docPath}?${mask.map((m) => `updateMask.fieldPaths=${encodeURIComponent(m)}`).join('&')}`, { fields });
const dbl = (n: number) => ({ doubleValue: n });
const int = (n: number) => ({ integerValue: String(n) });
const str = (s: string) => ({ stringValue: s });
const map = (f: Fields) => ({ mapValue: { fields: f } });
/** UserModel.toMap() of a new account as the Dart SDK encodes it (doubles stay doubles). */
const flutterNewUser = (uid: string): Fields => ({
	id: str(uid),
	displayName: str('New User'),
	isPremium: { booleanValue: false },
	xp: int(0),
	wallet: map({ coins: dbl(0), realMoney: dbl(0), pendingEarnings: dbl(0), currency: str('USD') }),
	transactionHistory: { arrayValue: {} },
	payoutSettings: { nullValue: null },
	earningsStats: map({ totalEarned: dbl(0), monthlyEarnings: dbl(0), weeklyEarnings: dbl(0), totalWithdrawn: dbl(0), availableForWithdrawal: dbl(0), totalSubscribers: int(0), totalPurchases: int(0), lastPayoutDate: { nullValue: null }, lastPayoutAmount: dbl(0) }),
	giftsReceived: { arrayValue: {} },
	giftsSent: { arrayValue: {} },
	totalGiftsValue: int(0)
});
const createAs = (token: string, uid: string, fields: Fields) => asUser(token, 'POST', `users?documentId=${uid}`, { fields });
let n = 0;
const email = (tag: string) => `${tag}-${Date.now()}-${++n}@example.com`;

const today = () => new Date().toISOString().slice(0, 10);

describe.skipIf(!HAVE_FN)('wallet function: the web client with PUBLIC_WALLET_FUNCTION on', () => {
	it('repairs on the server: 50 coins, the streak writes and a ledger entry in one transaction; a second tap spends nothing', async () => {
		const { uid } = await signedInUser('wrep');
		// a deadline in the future (the server checks the window with its own clock)
		const missed = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
		const deadline = new Date(Date.parse(`${missed}T00:00:00Z`) + 86_400_000 + 48 * 3_600_000).toISOString();
		await adminSet(`users/${uid}/streakState/current`, { ...G.broken, firstMissedDate: missed, repairDeadlineUtc: deadline, records: { ...G.broken.records, [missed]: { localDate: missed, status: 'missed', timeZoneId: 'UTC', activityIds: [] } }, version: 2 });
		await adminSet(`users/${uid}`, { displayName: 'W', wallet: { coins: 120, currency: 'USD' }, streakPrevious: 5 });
		const { wallet, requests } = walletServer();
		const tr = new StreakTracker({ prefs: new MemoryPrefs(), backend, wallet, timeZoneId: () => 'UTC' });
		const r = await tr.repairWithCoins({ uid, streakDays: 0, lastLoginDate: null });
		expect(r).toMatchObject({ cost: 50, coinsLeft: 70, isPremium: false });
		expect(r?.state.current).toBe(6);
		expect(requests).toEqual([{ action: 'streak_repair', requestId: expect.any(String), timeZoneId: 'UTC' }]);
		expect(await adminGet(`users/${uid}`)).toMatchObject({ wallet: { coins: 70, currency: 'USD' }, streakDays: 6, streakPrevious: 0, displayName: 'W' });
		expect(await adminGet(`users/${uid}/streakRepairs/${missed}`)).toMatchObject({ coinsSpent: 50 });
		expect(await adminGet(`users/${uid}/streakDays/${missed}`)).toMatchObject({ status: 'repair' });
		expect(await adminList(`walletLedger/${uid}/entries`)).toEqual([`repair_${requests[0].requestId}`]);
		expect(await tr.repairWithCoins({ uid, streakDays: 0, lastLoginDate: null })).toBeNull();
		expect((await adminGet(`users/${uid}`))?.wallet).toMatchObject({ coins: 70 });
	});

	it('a synced lesson writes no wallet field; the server pays 5 coins for the day, once', async () => {
		const { uid } = await signedInUser('wday');
		await adminSet(`users/${uid}`, { displayName: 'D', wallet: { coins: 2 } });
		const { wallet, requests } = walletServer();
		const coins: number[] = [];
		const tr = new StreakTracker({ prefs: new MemoryPrefs(), backend, wallet, onCoins: (c) => coins.push(c), timeZoneId: () => 'UTC' });
		await tr.record({ uid, streakDays: 0, lastLoginDate: null }, 'lessonRead', { completedLesson: true });
		await tr.lastSync;
		const ev = (await adminList(`users/${uid}/streakEvents`)).find((id) => id.startsWith('extended_'));
		expect(await adminGet(`users/${uid}/streakEvents/${ev}`)).toMatchObject({ eventType: 'streak_extended', walletClaim: true });
		expect(requests).toEqual([{ action: 'streak_claim' }]);
		expect(coins).toEqual([7]);
		expect((await adminGet(`users/${uid}`))?.wallet).toEqual({ coins: 7 });
		// claiming again (another sync, a retry) pays nothing
		await wallet.claimStreakCoins();
		expect((await adminGet(`users/${uid}`))?.wallet).toEqual({ coins: 7 });
		expect((await adminList(`walletLedger/${uid}/entries`)).filter((k) => k.startsWith('streak_day_'))).toHaveLength(1);
	});

	it('the ledger is unreadable and unwritable for the person it belongs to', async () => {
		const { uid } = await signedInUser('wledger');
		const token = (await (await backend()).getIdToken())!;
		expect(await asUser(token, 'PATCH', `walletLedger/${uid}/entries/streak_day_2099-01-01`, { fields: { amount: int(5) } })).toBe(403);
		expect((await fetch(`${REST}/walletLedger/${uid}`, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(403);
	});
});

describe('wallet fields: client writes', () => {
	const attempts: Array<[string, Fields, string[]]> = [
		['wallet.coins', { wallet: map({ coins: int(999999) }) }, ['wallet.coins']],
		['the whole wallet', { wallet: map({ coins: int(500), realMoney: dbl(10), pendingEarnings: dbl(0), currency: str('USD') }) }, ['wallet']],
		['removing the wallet', {}, ['wallet']],
		['transactionHistory', { transactionHistory: { arrayValue: { values: [map({ amount: int(500) })] } } }, ['transactionHistory']],
		['giftsReceived', { giftsReceived: { arrayValue: { values: [map({ coinValue: int(500) })] } } }, ['giftsReceived']],
		['giftsSent', { giftsSent: { arrayValue: { values: [map({ coinValue: int(1) })] } } }, ['giftsSent']],
		['totalGiftsValue', { totalGiftsValue: int(500) }, ['totalGiftsValue']],
		['earningsStats', { earningsStats: map({ totalEarned: dbl(500) }) }, ['earningsStats.totalEarned']],
		['referralCount (the referral limit)', { referralCount: int(0) }, ['referralCount']],
		['referralCode', { referralCode: str('STOLEN12') }, ['referralCode']]
	];

	it(LOCKED ? 'every coin field is refused to the owner (wallet lock)' : 'the owner can write every coin field today (the hole the lock closes)', async () => {
		const { uid } = await signedInUser('whole');
		await adminSet(`users/${uid}`, { displayName: 'H', wallet: { coins: 10, currency: 'USD' }, referralCount: 3, referralCode: 'ABCDEFGH' });
		const token = (await (await backend()).getIdToken())!;
		for (const [what, fields, mask] of attempts) {
			const status = await patchFields(token, `users/${uid}`, fields, mask);
			expect([what, status]).toEqual([what, LOCKED ? 403 : 200]);
		}
		if (LOCKED) expect(await adminGet(`users/${uid}`)).toMatchObject({ wallet: { coins: 10, currency: 'USD' }, referralCount: 3, referralCode: 'ABCDEFGH' });
	});

	it('the other fields of users/{uid} stay writable by the owner, also in the same write as an unchanged wallet', async () => {
		const { uid } = await signedInUser('wother');
		await adminSet(`users/${uid}`, { displayName: 'O', wallet: { coins: 10, currency: 'USD' }, xp: 5 });
		const token = (await (await backend()).getIdToken())!;
		expect(await patchFields(token, `users/${uid}`, { displayName: str('Renamed'), bio: str('hi'), xp: int(15), streakDays: int(2) }, ['displayName', 'bio', 'xp', 'streakDays'])).toBe(200);
		// a full map written back unchanged (what a set() of the whole profile does) is not a change
		expect(await patchFields(token, `users/${uid}`, { wallet: map({ coins: int(10), currency: str('USD') }), bio: str('again') }, ['wallet', 'bio'])).toBe(200);
		expect(await adminGet(`users/${uid}`)).toMatchObject({ displayName: 'Renamed', bio: 'again', xp: 15, wallet: { coins: 10 } });
	});

	it('a new account starts with Flutter\'s exact UserModel.toMap (0.0 doubles) and with the web\'s newUserDoc', async () => {
		const f = await signUp(email('wflutter'));
		expect(await createAs(f.token, f.uid, flutterNewUser(f.uid))).toBe(200);
		expect((await adminGet(`users/${f.uid}`))?.wallet).toEqual({ coins: 0, realMoney: 0, pendingEarnings: 0, currency: 'USD' });
		// the web registration (signedInUser goes through backend.registerWithEmail, which writes newUserDoc)
		const { uid } = await signedInUser('wweb');
		expect(await adminGet(`users/${uid}`)).toMatchObject({ wallet: { coins: 0 }, totalGiftsValue: 0 });
	});

	it(LOCKED ? 'a new account cannot start with coins, money or referral fields' : 'a new account can start with any balance today', async () => {
		const rich: Array<[string, Fields]> = [
			['coins', { wallet: map({ coins: int(500), currency: str('USD') }) }],
			['realMoney', { wallet: map({ realMoney: dbl(9.5) }) }],
			['an extra wallet field', { wallet: map({ coins: int(0), bonus: int(500) }) }],
			['transactionHistory', { transactionHistory: { arrayValue: { values: [int(1)] } } }],
			['earningsStats', { earningsStats: map({ availableForWithdrawal: dbl(100) }) }],
			['totalGiftsValue', { totalGiftsValue: int(1) }],
			['referralCount', { referralCount: int(0) }]
		];
		for (const [what, extra] of rich) {
			const a = await signUp(email('wrich'));
			const status = await createAs(a.token, a.uid, { ...flutterNewUser(a.uid), ...extra });
			expect([what, status]).toEqual([what, LOCKED ? 403 : 200]);
		}
	});

	it('an admin can still correct a balance directly', async () => {
		const { uid } = await signedInUser('wtarget');
		// the admin account may already exist (admin.test.ts): sign up, else sign in
		const idt = (path: string) => fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/${path}?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'reikomuk@gmail.com', password: 'secret123', returnSecureToken: true }) }).then((r) => r.json() as Promise<{ idToken?: string }>);
		const token = (await idt('accounts:signUp')).idToken ?? (await idt('accounts:signInWithPassword')).idToken!;
		expect(await patchFields(token, `users/${uid}`, { wallet: map({ coins: int(42) }) }, ['wallet.coins'])).toBe(200);
		expect((await adminGet(`users/${uid}`))?.wallet).toMatchObject({ coins: 42 });
	});
});

describe.runIf(LOCKED)('wallet lock: apps that still write coins themselves (why old versions must be gone first)', () => {
	it('the old client repair is refused and changes nothing', async () => {
		const { uid } = await signedInUser('wold');
		await adminSet(`users/${uid}/streakState/current`, { ...G.broken, version: 2 });
		await adminSet(`users/${uid}`, { displayName: 'O', wallet: { coins: 120 } });
		const tr = new StreakTracker({ prefs: new MemoryPrefs(), backend, now: () => new Date('2026-03-08T10:00:00Z'), timeZoneId: () => 'UTC' });
		expect(await tr.repairWithCoins({ uid, streakDays: 0, lastLoginDate: null })).toBeNull();
		expect((await adminGet(`users/${uid}`))?.wallet).toEqual({ coins: 120 });
		expect(await adminList(`users/${uid}/streakRepairs`)).toEqual([]);
	});

	it('the old streak sync (coins in the transaction) is refused as a whole; without the wallet field it goes through', async () => {
		const b = await backend();
		const { uid } = await signedInUser('woldsync');
		const now = new Date();
		const event = activityFromMap({ id: `${now.getTime() * 1000}_lessonRead`, localDate: today(), startedAtUtc: now.toISOString(), timeZoneId: 'UTC', activity: 'lessonRead', xpEarned: 0, completedLesson: true });
		const plan = (creditCoins: boolean) => (stateDoc: Record<string, unknown> | null, userDoc: Record<string, unknown> | null) => planStreakSync({ stateDoc, userDoc, pending: [event], now, timeZoneId: 'UTC', fallbackUserStreak: 0, fallbackLastLogin: null, creditCoins });
		expect(await denied(b.runStreakTransaction(uid, plan(true)))).toBe('permission-denied');
		expect(await adminList(`users/${uid}/streakEvents`)).toEqual([]);
		expect((await b.runStreakTransaction(uid, plan(false))).current).toBe(1);
		expect((await adminGet(`users/${uid}`))?.wallet).toMatchObject({ coins: 0 });
	});
});
