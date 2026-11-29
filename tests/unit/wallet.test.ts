// The web client of the Supabase `wallet` function (PUBLIC_WALLET_FUNCTION) and the tracker in that mode.
import { describe, expect, it } from 'vitest';
import golden from './fixtures/streak-repair-golden.json';
import { utcCalendar } from './streak-golden-helpers';
import { createWalletClient, isWalletFunctionEnabled, parseClaim, parseRepair, type WalletApi } from '../../src/lib/features/wallet/wallet-client';
import { StreakTracker, type StreakUser } from '../../src/lib/features/streak/streak-tracker';
import { planStreakSync } from '../../src/lib/domain/streak-sync';
import { activityFromMap, stateFromMap, type StreakMap } from '../../src/lib/domain/streak';
import { MemoryPrefs } from '../../src/lib/storage/prefs';
import type { Backend } from '../../src/lib/firebase/backend';

const G = golden as unknown as Record<string, any>;
const user: StreakUser = { uid: 'u1', streakDays: 0, lastLoginDate: null };

describe('PUBLIC_WALLET_FUNCTION', () => {
	it('is on only for exactly "true" (default off)', () => {
		expect(isWalletFunctionEnabled('true')).toBe(true);
		for (const v of [undefined, '', 'false', 'TRUE', '1', 'yes']) expect(isWalletFunctionEnabled(v)).toBe(false);
	});
});

describe('wallet client', () => {
	function fakeFetch(status: number, body: unknown) {
		const calls: Array<{ url: string; init: RequestInit }> = [];
		const fetchFn = (async (url: string, init: RequestInit) => {
			calls.push({ url, init });
			return new Response(JSON.stringify(body), { status });
		}) as unknown as typeof fetch;
		return { calls, fetchFn };
	}

	it('sends only the Firebase ID token and the action; the amount is never sent', async () => {
		const { calls, fetchFn } = fakeFetch(200, { ok: true, cost: 50, coins: 70, isPremium: false, state: G.repairOk.state });
		const w = createWalletClient({ baseUrl: 'https://x.supabase.co', getToken: async () => 'idtoken', fetchFn });
		const r = await w.repairStreak({ requestId: 'req-1', timeZoneId: 'Europe/Paris' });
		expect(r).toMatchObject({ ok: true, cost: 50, coins: 70, isPremium: false });
		expect(r.state?.current).toBe(6);
		expect(calls[0].url).toBe('https://x.supabase.co/functions/v1/wallet');
		expect(calls[0].init.headers).toEqual({ Authorization: 'Bearer idtoken', 'Content-Type': 'application/json' });
		expect(JSON.parse(String(calls[0].init.body))).toEqual({ action: 'streak_repair', requestId: 'req-1', timeZoneId: 'Europe/Paris' });
	});

	it('signed out: no request', async () => {
		const { calls, fetchFn } = fakeFetch(200, {});
		const w = createWalletClient({ baseUrl: 'https://x', getToken: async () => null, fetchFn });
		expect(await w.repairStreak({ requestId: 'r', timeZoneId: 'UTC' })).toEqual({ ok: false, code: 'unauthorized', coins: undefined });
		expect(await w.claimStreakCoins()).toBeNull();
		expect(calls).toHaveLength(0);
	});

	it('parses refusals, server errors and malformed answers as failures', () => {
		expect(parseRepair(200, { ok: false, code: 'not_enough_coins', coins: 12 })).toEqual({ ok: false, code: 'not_enough_coins', coins: 12 });
		expect(parseRepair(503, { ok: false })).toMatchObject({ ok: false, code: 'temporary' });
		expect(parseRepair(200, { ok: true, cost: 50 })).toEqual({ ok: false, code: 'bad_response' });
		expect(parseClaim(200, { ok: true, credited: 5, coins: 25 })).toEqual({ credited: 5, coins: 25 });
		expect(parseClaim(401, { ok: false })).toBeNull();
		expect(parseClaim(200, { ok: true })).toBeNull();
	});

	it('a network failure is reported, not thrown', async () => {
		const w = createWalletClient({ baseUrl: 'https://x', getToken: async () => 't', fetchFn: (() => Promise.reject(new TypeError('offline'))) as unknown as typeof fetch });
		expect(await w.repairStreak({ requestId: 'r', timeZoneId: 'UTC' })).toEqual({ ok: false, code: 'network' });
		expect(await w.claimStreakCoins()).toBeNull();
	});
});

describe('planStreakSync without client coins', () => {
	const now = new Date('2026-03-10T10:00:00Z');
	const ev = activityFromMap({ id: '1_lessonRead', localDate: '2026-03-10', startedAtUtc: now.toISOString(), timeZoneId: 'UTC', activity: 'lessonRead', xpEarned: 0, completedLesson: true });
	const plan = (creditCoins?: boolean) =>
		planStreakSync({ stateDoc: null, userDoc: { wallet: { coins: 7 } }, pending: [ev], now, timeZoneId: 'UTC', fallbackUserStreak: 0, fallbackLastLogin: null, calendar: utcCalendar, creditCoins });

	it('default (Flutter today): credits the coins in the transaction, events unmarked', () => {
		const w = plan().writes!;
		expect(w.user.wallet).toEqual({ coins: 12 });
		expect(w.events.find((e) => e.id.startsWith('extended_'))?.data).not.toHaveProperty('walletClaim');
	});

	it('creditCoins false: no wallet field at all, streak events marked for the server', () => {
		const w = plan(false).writes!;
		expect(w.user).not.toHaveProperty('wallet');
		expect(w.events.find((e) => e.id === 'extended_2026-03-10_1')?.data).toMatchObject({ eventType: 'streak_extended', walletClaim: true });
		// the rest of the transaction is unchanged
		const { wallet: _w, ...rest } = plan(true).writes!.user;
		expect(w.user).toEqual(rest);
	});
});

describe('StreakTracker with the wallet function', () => {
	function fakeWallet(answers: Array<Awaited<ReturnType<WalletApi['repairStreak']>>>) {
		const calls: Array<{ requestId: string; timeZoneId: string } | 'claim'> = [];
		const wallet: WalletApi = {
			repairStreak: async (i) => {
				calls.push(i);
				return answers.shift() ?? { ok: false, code: 'network' };
			},
			claimStreakCoins: async () => {
				calls.push('claim');
				return { credited: 5, coins: 30 };
			}
		};
		return { calls, wallet };
	}
	const noBackend = (async () => {
		throw new Error('the client must not run a repair transaction');
	}) as unknown as () => Promise<Backend>;

	it('repairs on the server, saves the returned state and never opens a Firestore transaction', async () => {
		const { calls, wallet } = fakeWallet([{ ok: true, state: stateFromMap(G.repairOk.state as StreakMap), cost: 0, coins: 3, isPremium: true }]);
		const tr = new StreakTracker({ prefs: new MemoryPrefs(), backend: noBackend, wallet, requestId: () => 'req-1', timeZoneId: () => 'UTC', calendar: utcCalendar });
		const r = await tr.repairWithCoins(user);
		expect(r).toMatchObject({ cost: 0, coinsLeft: 3, isPremium: true });
		expect(tr.cachedStreak).toBe(6);
		expect(calls).toEqual([{ requestId: 'req-1', timeZoneId: 'UTC' }]);
	});

	it('retries a lost answer once with the same request id; a refusal is not retried', async () => {
		const lost = fakeWallet([{ ok: false, code: 'network' }, { ok: true, state: stateFromMap(G.repairOk.state as StreakMap), cost: 50, coins: 70 }]);
		let n = 0;
		const tr = new StreakTracker({ prefs: new MemoryPrefs(), backend: noBackend, wallet: lost.wallet, requestId: () => `req-${++n}`, timeZoneId: () => 'UTC' });
		expect(await tr.repairWithCoins(user)).toMatchObject({ coinsLeft: 70 });
		expect(lost.calls).toEqual([{ requestId: 'req-1', timeZoneId: 'UTC' }, { requestId: 'req-1', timeZoneId: 'UTC' }]);
		const refused = fakeWallet([{ ok: false, code: 'not_enough_coins' }]);
		const tr2 = new StreakTracker({ prefs: new MemoryPrefs(), backend: noBackend, wallet: refused.wallet, timeZoneId: () => 'UTC' });
		expect(await tr2.repairWithCoins(user)).toBeNull();
		expect(refused.calls).toHaveLength(1);
	});

	it('a synced lesson writes no wallet field and asks the server to pay; the balance is reported', async () => {
		const userDocs: Array<Record<string, unknown>> = [];
		const backend = {
			async runStreakTransaction(_uid: string, plan: Parameters<Backend['runStreakTransaction']>[1]) {
				const p = plan(null, { wallet: { coins: 25 } });
				if (p.writes) userDocs.push(p.writes.user);
				return p.state;
			}
		} as unknown as Backend;
		const { calls, wallet } = fakeWallet([]);
		const coins: number[] = [];
		const tr = new StreakTracker({ prefs: new MemoryPrefs(), backend: async () => backend, wallet, onCoins: (c) => coins.push(c), now: () => new Date('2026-03-10T10:00:00Z'), timeZoneId: () => 'UTC', calendar: utcCalendar });
		await tr.record(user, 'lessonRead', { completedLesson: true });
		await tr.lastSync;
		expect(userDocs).toHaveLength(1);
		expect(userDocs[0]).not.toHaveProperty('wallet');
		expect(calls).toEqual(['claim']);
		expect(coins).toEqual([30]);
	});
});
