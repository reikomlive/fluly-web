import { describe, expect, it } from 'vitest';
import golden from '../unit/fixtures/streak-repair-golden.json';
import { StreakTracker } from '../../src/lib/features/streak/streak-tracker';
import { MemoryPrefs } from '../../src/lib/storage/prefs';
import { planRepair } from '../../src/lib/domain/streak-repair';
import { stateFromMap, type StreakMap } from '../../src/lib/domain/streak';
import { adminGet, adminList, adminSet, backend, denied, signedInUser } from './helpers';

const G = golden as unknown as Record<string, any>;
// With backend-patches/firestore-wallet-lock.patch (WALLET_LOCK=1) the client may no longer write the wallet: the client-side repair
// below is refused and the same repair runs in the wallet function instead (tests/integration/wallet.test.ts covers both).
const WALLET_LOCKED = process.env.WALLET_LOCK_PATCHED === '1';
const utc = {
	weekday: (i: Date) => (i.getUTCDay() === 0 ? 7 : i.getUTCDay()),
	dateKey: (i: Date) => i.toISOString().slice(0, 10),
	endOfDayUtc: (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400000)
};
const tracker = (nowIso: string) => new StreakTracker({ prefs: new MemoryPrefs(), backend, now: () => new Date(nowIso), timeZoneId: () => 'UTC', calendar: utc });

async function seedBroken(uid: string, user: Record<string, any>) {
	await adminSet(`users/${uid}/streakState/current`, { ...G.broken, version: 2 });
	await adminSet(`users/${uid}`, user);
}

describe('streak repair with coins (real rules)', () => {
	it.skipIf(WALLET_LOCKED)('spends 50 coins in one transaction: wallet, repair day, repair record, events, state and the legacy fields', async () => {
		const { uid } = await signedInUser('rep');
		await seedBroken(uid, { displayName: 'R', wallet: { coins: 120, currency: 'USD' }, streakDays: 0, streakPrevious: 5, streakRepairDeadline: new Date('2026-03-10T00:00:00Z') });
		const r = await tracker('2026-03-08T10:00:00Z').repairWithCoins({ uid, streakDays: 0, lastLoginDate: null });
		expect(r).toMatchObject({ cost: 50, coinsLeft: 70 });
		const user = await adminGet(`users/${uid}`);
		expect(user).toMatchObject({ wallet: { coins: 70, currency: 'USD' }, streakDays: 6, longestStreak: 6, streakPrevious: 0, lastActiveDate: '2026-03-05', displayName: 'R' });
		expect(user).not.toHaveProperty('streakRepairDeadline');
		expect(user?.streakUpdatedAt).toBeTruthy();
		expect(await adminGet(`users/${uid}/streakState/current`)).toMatchObject({ version: 2, current: 6, repaired: true, previousStreak: 0 });
		expect(await adminGet(`users/${uid}/streakDays/2026-03-07`)).toMatchObject({ status: 'repair' });
		expect(await adminGet(`users/${uid}/streakRepairs/2026-03-07`)).toMatchObject({ localDate: '2026-03-07', coinsSpent: 50 });
		expect(await adminList(`users/${uid}/streakEvents`)).toEqual(['repairCompleted_2026-03-07', 'repairStarted_2026-03-07']);
		// a second try spends nothing
		expect(await tracker('2026-03-08T11:00:00Z').repairWithCoins({ uid, streakDays: 0, lastLoginDate: null })).toBeNull();
		expect((await adminGet(`users/${uid}`))?.wallet).toMatchObject({ coins: 70 });
	});

	it.skipIf(WALLET_LOCKED)('writes nothing with too few coins or after the 48 hour window', async () => {
		const poor = await signedInUser('poor');
		await seedBroken(poor.uid, { displayName: 'P', wallet: { coins: 49 } });
		expect(await tracker('2026-03-08T10:00:00Z').repairWithCoins({ uid: poor.uid, streakDays: 0, lastLoginDate: null })).toBeNull();
		expect(await adminList(`users/${poor.uid}/streakRepairs`)).toEqual([]);
		const late = await signedInUser('late');
		await seedBroken(late.uid, { displayName: 'L', wallet: { coins: 500 } });
		expect(await tracker('2026-03-10T00:00:01Z').repairWithCoins({ uid: late.uid, streakDays: 0, lastLoginDate: null })).toBeNull();
		expect((await adminGet(`users/${late.uid}`))?.wallet).toMatchObject({ coins: 500 });
	});

	it.skipIf(WALLET_LOCKED)('is free for a Premium account (isPremium is read from the document, never written)', async () => {
		const { uid } = await signedInUser('prem');
		await seedBroken(uid, { displayName: 'P', wallet: { coins: 3 }, isPremium: true });
		const r = await tracker('2026-03-08T10:00:00Z').repairWithCoins({ uid, streakDays: 0, lastLoginDate: null });
		expect(r).toMatchObject({ cost: 0, coinsLeft: 3, isPremium: true });
		expect(await adminGet(`users/${uid}/streakRepairs/2026-03-07`)).toMatchObject({ coinsSpent: 0 });
		expect(await adminGet(`users/${uid}`)).toMatchObject({ isPremium: true });
	});

	it('another person\'s streak documents and wallet cannot be written', async () => {
		const b = await backend();
		const a = await signedInUser('victim');
		await seedBroken(a.uid, { displayName: 'V', wallet: { coins: 500 } });
		await signedInUser('thief');
		const code = await denied(b.runStreakAction(a.uid, (stateDoc, userDoc) => planRepair({ stateDoc, userDoc, fallback: stateFromMap(G.broken as StreakMap), now: new Date('2026-03-08T10:00:00Z'), timeZoneId: 'UTC' })));
		expect(code).toBe('permission-denied');
		expect((await adminGet(`users/${a.uid}`))?.wallet).toMatchObject({ coins: 500 });
	});
});

describe('rest day planning (real rules)', () => {
	it('writes streakDays/{date} and streakState only, two days a week', async () => {
		const { uid } = await signedInUser('rest');
		await adminSet(`users/${uid}/streakState/current`, { ...G.restStart, version: 2 });
		await adminSet(`users/${uid}`, { displayName: 'R' });
		const tr = tracker('2026-03-10T12:00:00Z');
		const user = { uid, streakDays: 0, lastLoginDate: null };
		expect(await tr.planRestDay(user, new Date(2026, 2, 12))).toBe(true);
		expect(await tr.planRestDay(user, new Date(2026, 2, 13))).toBe(true);
		expect(await tr.planRestDay(user, new Date(2026, 2, 14))).toBe(false);
		expect(await adminList(`users/${uid}/streakDays`)).toEqual(['2026-03-12', '2026-03-13']);
		expect(await adminGet(`users/${uid}/streakDays/2026-03-12`)).toMatchObject({ status: 'rest' });
		expect(await adminGet(`users/${uid}/streakState/current`)).toMatchObject({ restDayDates: ['2026-03-12', '2026-03-13'], version: 2, current: 1 });
		expect(await adminGet(`users/${uid}`)).not.toHaveProperty('streakDays');
	});
});
