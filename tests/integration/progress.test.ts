import { describe, expect, it } from 'vitest';
import { MemoryPrefs } from '../../src/lib/storage/prefs';
import { guestId, readJournal, recordLessonCompleted, recordLessonOpened, recordWordSaved, recordXp, recordListening } from '../../src/lib/domain/guest';
import { activityFromMap, emptyStreakState, stateToMap } from '../../src/lib/domain/streak';
import { planStreakSync } from '../../src/lib/domain/streak-sync';
import { activityDateId, nextLessonCounters } from '../../src/lib/domain/lesson-completion';
import { adminGet, adminList, backend, denied, signedInUser } from './helpers';

describe('guest migration with the marker', () => {
	it('claims the counters once, upserts lessons, words and the activity, and is idempotent when repeated', async () => {
		const b = await backend();
		const { uid } = await signedInUser('mig');
		const prefs = new MemoryPrefs();
		recordLessonOpened(prefs, { lessonId: 'l1', languageCode: 'es' });
		recordWordSaved(prefs, { cleanId: 'hola', word: 'hola', translation: 'hello', languageCode: 'es', lessonId: 'l1', status: 2 });
		recordXp(prefs, { xp: 50, languageCode: 'es' });
		recordLessonCompleted(prefs, { lessonId: 'l1', languageCode: 'es' });
		recordListening(prefs, { seconds: 90, languageCode: 'es', lessonId: 'l1' });
		const journal = readJournal(prefs);
		const gid = guestId(prefs, () => '11111111-1111-4111-8111-111111111111');
		expect(await b.migrateGuest(uid, journal, gid)).toBe(true);
		const user = await adminGet(`users/${uid}`);
		expect(user).toMatchObject({ xp: 50, lessonsCompleted: 1, totalListeningMinutes: 2 });
		expect(await adminGet(`users/${uid}/guest_migrations/${gid}`)).toMatchObject({ guestId: gid, schemaVersion: 2 });
		expect(await adminGet(`users/${uid}/lesson_progress/l1`)).toMatchObject({ completed: true, migratedFromGuest: gid });
		expect(await adminGet(`users/${uid}/vocabulary/hola`)).toMatchObject({ word: 'hola', userId: uid, migratedFromGuest: gid });
		expect(await adminGet(`users/${uid}/guest_activity/${gid}`)).toMatchObject({ guestId: gid });
		// a second run (a retry, or another tab) must not double the counters
		expect(await b.migrateGuest(uid, journal, gid)).toBe(true);
		expect(await adminGet(`users/${uid}`)).toMatchObject({ xp: 50, lessonsCompleted: 1, totalListeningMinutes: 2 });
		expect(await adminList(`users/${uid}/vocabulary`)).toEqual(['hola']);
	});
});

describe('streak transaction', () => {
	const act = (iso: string) => activityFromMap({ id: `${Date.parse(iso)}_lessonRead`, localDate: iso.slice(0, 10), startedAtUtc: iso, timeZoneId: 'UTC', activity: 'lessonRead', xpEarned: 0, completedLesson: true });

	it('writes streakState/current, streakDays, streakEvents and the legacy fields; a later no-change read writes nothing', async () => {
		const b = await backend();
		const { uid } = await signedInUser('streak');
		const now = new Date();
		const local = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
		const event = activityFromMap({ id: `${now.getTime() * 1000}_lessonRead`, localDate: local, startedAtUtc: now.toISOString(), timeZoneId: 'UTC', activity: 'lessonRead', xpEarned: 0, completedLesson: true });
		// Under the wallet lock (WALLET_LOCK=1) the client leaves the coins to the wallet function (tests/integration/wallet.test.ts).
		const locked = process.env.WALLET_LOCK_PATCHED === '1';
		const state = await b.runStreakTransaction(uid, (stateDoc, userDoc) => planStreakSync({ stateDoc, userDoc, pending: [event], now, timeZoneId: 'UTC', fallbackUserStreak: 0, fallbackLastLogin: null, creditCoins: !locked }));
		expect(state.current).toBe(1);
		expect(await adminGet(`users/${uid}/streakState/current`)).toMatchObject({ version: 2, current: 1, lastActiveDate: local });
		expect(await adminList(`users/${uid}/streakDays`)).toEqual([local]);
		expect(await adminList(`users/${uid}/streakEvents`)).toEqual([`extended_${local}_1`]);
		const user = await adminGet(`users/${uid}`);
		expect(user).toMatchObject({ streakDays: 1, longestStreak: 1, lastActiveDate: local, lastStreakActivity: 'lessonRead', wallet: { coins: locked ? 0 : 5 } });
		expect(user?.lastLoginDate).toBeTruthy();
		expect(user?.streakUpdatedAt).toBeTruthy();
		expect(user).not.toHaveProperty('streakRepairDeadline');
		// reading again with nothing pending and nothing changed: no write (the transaction still reads both documents)
		const before = await adminGet(`users/${uid}/streakState/current`);
		await b.runStreakTransaction(uid, (stateDoc, userDoc) => planStreakSync({ stateDoc, userDoc, pending: [], now, timeZoneId: 'UTC', fallbackUserStreak: 0, fallbackLastLogin: null }));
		expect((await adminGet(`users/${uid}/streakState/current`))?.updatedAt).toEqual(before?.updatedAt);
		void act; void emptyStreakState; void stateToMap;
	});

	it('another user\'s streak documents cannot be written', async () => {
		const b = await backend();
		const a = await signedInUser('sa');
		await signedInUser('sb');
		const now = new Date();
		const event = act(now.toISOString());
		const code = await denied(b.runStreakTransaction(a.uid, (stateDoc, userDoc) => planStreakSync({ stateDoc, userDoc, pending: [event], now, timeZoneId: 'UTC', fallbackUserStreak: 0, fallbackLastLogin: null })));
		expect(code).toBe('permission-denied');
	});
});

describe('lesson completion counters and the activity log', () => {
	it('setLessonCounters merges the three fields; logActivitySession adds up and unions lesson ids', async () => {
		const b = await backend();
		const { uid } = await signedInUser('done');
		const now = new Date();
		const c = nextLessonCounters({ lessonsCompleted: 4, todayLessonsCompleted: 1, lastLessonDate: new Date('2020-01-01') }, now);
		await b.setLessonCounters(uid, c);
		const user = await adminGet(`users/${uid}`);
		expect(user).toMatchObject({ lessonsCompleted: 5, todayLessonsCompleted: 1, displayName: 'Test User' }); // merge: other fields kept
		expect(user?.lastLessonDate).toBeTruthy();
		const dateId = activityDateId(now);
		await b.logActivitySession(uid, dateId, { minutes: 0, xp: 50, lessonId: 'a' });
		await b.logActivitySession(uid, dateId, { minutes: 3, xp: 20, lessonId: 'b' });
		await b.logActivitySession(uid, dateId, { minutes: 0, xp: 5, lessonId: 'a' });
		const log = await adminGet(`users/${uid}/activity_log/${dateId}`);
		expect(log).toMatchObject({ totalMinutes: 3, totalXP: 75 });
		expect((log?.lessonsInteracted as string[]).sort()).toEqual(['a', 'b']);
		expect(log?.lastActive).toBeTruthy();
		await b.addXp(uid, 10);
		await b.addXp(uid, 5);
		expect((await adminGet(`users/${uid}`))?.xp).toBe(15);
	});
});
