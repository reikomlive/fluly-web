import { describe, expect, it } from 'vitest';
import { answerUpdate, challengeDoc, leaderboardUpdate, newSessionDoc, playerDoc, queueDoc, resultDoc, seedUpdate } from '../../src/lib/domain/games';
import { challengesCol, leaderboardPath, queueCol, resultPath, sessionPath } from '../../src/lib/features/games/game-paths';
import { adminGet, backend, denied, PASSWORD, signedInUser, waitForSession } from './helpers';

type U = { uid: string; email: string };
async function as(u: U): Promise<void> {
	expect(await (await backend()).signInWithEmail(u.email, PASSWORD)).toBe('ok');
	await waitForSession(u.uid);
}
const pl = (u: U, n: string) => playerDoc({ userId: u.uid, displayName: n, photoUrl: null, languageLevel: 'A1', xp: 0 });

describe('games against the real rules', () => {
	it('challenge: send, the target accepts with a session, the sender cannot accept for them', async () => {
		const b = await backend();
		const a = await signedInUser('gm-a', 'A');
		const t = await signedInUser('gm-t', 'T');
		await as(a);
		await b.gameSet(`${challengesCol}/gc1`, challengeDoc('gc1', pl(a, 'A') as never, t.uid, 'fr', 'beginner'));
		expect(await denied(b.gameSet(`${challengesCol}/gc2`, challengeDoc('gc2', pl(t, 'T') as never, a.uid, 'fr', 'beginner')))).toBe('permission-denied'); // not from me
		expect(await denied(b.gameUpdate(`${challengesCol}/gc1`, { status: 'accepted', sessionId: 'x' }))).toBe('permission-denied'); // the sender may only cancel
		await as(t);
		const seen: number[] = [];
		const stop = b.gameWatchQuery(challengesCol, [['toUserId', '==', t.uid], ['status', '==', 'pending'], ['expiresAt', '>', { $timestamp: new Date().toISOString() }]], (d) => seen.push(d.length));
		await expect.poll(() => seen.at(-1)).toBe(1);
		stop();
		const sid = await b.gameNewId('games/word_duel_sessions/active');
		await b.gameSet(sessionPath(sid), newSessionDoc(sid, pl(t, 'T'), 'fr', 'beginner'));
		await b.gameUpdate(`${challengesCol}/gc1`, { status: 'accepted', sessionId: sid });
		expect(await adminGet(`games/wordDuel/challenges/gc1`)).toMatchObject({ status: 'accepted', sessionId: sid });
	});

	it('queue: write my entry, another player claims it, I can delete mine', async () => {
		const b = await backend();
		const w = await signedInUser('gm-w', 'W');
		const c = await signedInUser('gm-c', 'C');
		await as(w);
		await b.gameSet(`${queueCol}/${w.uid}`, queueDoc({ userId: w.uid, displayName: 'W' }, 'fr', 'beginner'));
		expect(await denied(b.gameSet(`${queueCol}/${c.uid}`, queueDoc({ userId: c.uid, displayName: 'C' }, 'fr', 'beginner')))).toBe('permission-denied'); // somebody else's entry
		await b.gameUpdate(`${queueCol}/${w.uid}`, { sessionId: 'sess' });
		await as(c);
		const found = await b.gameQuery(queueCol, [['languageCode', '==', 'fr'], ['difficultyLevel', '==', 'beginner'], ['status', '==', 'waiting'], ['expiresAt', '>', { $timestamp: new Date().toISOString() }]], 5);
		expect(found.map((d) => d.id)).toContain(w.uid);
		await b.gameUpdate(`${queueCol}/${w.uid}`, { status: 'matched', matchedId: c.uid, matchedAt: { $timestamp: new Date().toISOString() } });
		expect(await denied(b.gameDelete(`${queueCol}/${w.uid}`))).toBe('permission-denied');
		await as(w);
		await b.gameDelete(`${queueCol}/${w.uid}`);
		expect(await adminGet(`games/wordDuel/matchmaking_queue/${w.uid}`)).toBeNull();
	});

	it('a duel: answers in a transaction, completion writes my result once, XP and leaderboard', async () => {
		const b = await backend();
		const p1 = await signedInUser('gm-p1', 'P1');
		const p2 = await signedInUser('gm-p2', 'P2');
		await as(p1);
		const sid = await b.gameNewId('games/word_duel_sessions/active');
		await b.gameSet(sessionPath(sid), newSessionDoc(sid, pl(p1, 'P1'), 'fr', 'beginner'));
		await b.gameUpdate(sessionPath(sid), seedUpdate([{ word: 'maison', translation: 'house' }]));
		await as(p2);
		await b.gameUpdate(sessionPath(sid), { player2: pl(p2, 'P2'), status: 'countdown' });
		await b.gameUpdate(sessionPath(sid), { status: 'active', startedAt: { $timestamp: new Date().toISOString() } });
		await b.gameTransact(sessionPath(sid), (d) => answerUpdate(d!, { roundIndex: 0, isPlayer1: false, answer: 'house', now: Date.now() }));
		await as(p1);
		await b.gameTransact(sessionPath(sid), (d) => answerUpdate(d!, { roundIndex: 0, isPlayer1: true, answer: 'home', now: Date.now() }));
		expect(await adminGet(sessionPath(sid))).toMatchObject({ status: 'completed', winnerId: p2.uid, player2Score: 1, player1Score: 0 });
		// P2 completes: result (create only), XP, leaderboard
		await as(p2);
		const before = Number((await adminGet(`users/${p2.uid}`))?.xp ?? 0);
		await b.gameSet(resultPath(p2.uid, sid), resultDoc({ sessionId: sid, me: p2.uid, outcome: 'won', xp: 100, opponent: null, stats: {} }));
		await b.addXp(p2.uid, 100);
		await b.gameTransact(leaderboardPath(p2.uid), (d) => leaderboardUpdate(d, { me: p2.uid, won: true, draw: false, xp: 100 }), 'merge');
		expect(Number((await adminGet(`users/${p2.uid}`))?.xp)).toBe(before + 100);
		expect(await adminGet(`games/wordDuel/leaderboards/${p2.uid}`)).toMatchObject({ wins: 1, xpFromGames: 100 });
		// a result can be written once and read only by its owner; nobody writes into another person's results
		expect(await denied(b.gameSet(resultPath(p2.uid, sid), resultDoc({ sessionId: sid, me: p2.uid, outcome: 'won', xp: 100, opponent: null, stats: {} })))).toBe('permission-denied');
		expect(await denied(b.gameSet(resultPath(p1.uid, sid), resultDoc({ sessionId: sid, me: p1.uid, outcome: 'lost', xp: 10, opponent: null, stats: {} })))).toBe('permission-denied');
		expect(await denied(b.gameGet(resultPath(p1.uid, sid)))).toBe('permission-denied');
	});
});

describe('the game leaderboard (real rules)', () => {
	const row = (uid: string, xp: number, wins: number, extra: Record<string, unknown> = {}) => ({ userId: uid, wins, losses: 0, draws: 0, xpFromGames: xp, winStreak: wins, gamesPlayed: wins, ...extra }) as never;

	// the XP values are far above anything a duel writes (10 to 135), so earlier tests' rows in the shared emulator never tie with them
	it('reads the top rows by XP, best first, at most the limit, for any signed-in person', async () => {
		const b = await backend();
		await signedInUser('lb-read');
		const { adminSet } = await import('./helpers');
		for (const [id, xp] of [['lbr1', 700100], ['lbr2', 700410], ['lbr3', 700230], ['lbr4', 700020]] as const) await adminSet(`games/wordDuel/leaderboards/${id}`, row(id, xp, Math.ceil((xp % 1000) / 100)));
		const { leaderboardRows } = await import('../../src/lib/domain/games');
		const docs = await b.getGameLeaderboard('wordDuel', 3);
		expect(docs).toHaveLength(3);
		expect(leaderboardRows(docs).map((r) => [r.userId, r.xpFromGames])).toEqual([['lbr2', 700410], ['lbr3', 700230], ['lbr1', 700100]]);
	});

	it('a finished duel updates my row exactly as Flutter does, twice in a row, and the next read shows it', async () => {
		const b = await backend();
		const me = await signedInUser('lb-me');
		await b.gameTransact(leaderboardPath(me.uid), (d) => leaderboardUpdate(d, { me: me.uid, won: true, draw: false, xp: 100 }), 'merge');
		await b.gameTransact(leaderboardPath(me.uid), (d) => leaderboardUpdate(d, { me: me.uid, won: false, draw: false, xp: 10 }), 'merge');
		await b.gameTransact(leaderboardPath(me.uid), (d) => leaderboardUpdate(d, { me: me.uid, won: false, draw: true, xp: 25 }), 'merge');
		expect(await adminGet(leaderboardPath(me.uid))).toMatchObject({ wins: 1, losses: 1, draws: 1, gamesPlayed: 3, xpFromGames: 135, winStreak: 0 });
	});

	// backend-patches/firestore-game-leaderboards.patch: set LEADERBOARD_PATCHED=1 and FLULY_RULES to the patched rules to run the strict half.
	it('forged rows: what the current rules allow, and what the proposed patch refuses', async () => {
		const b = await backend();
		const me = await signedInUser('lb-forge');
		const forged = () => b.gameSet(leaderboardPath(me.uid), row(me.uid, 999999, 500, { gamesPlayed: 500 }), true);
		if (process.env.LEADERBOARD_PATCHED) {
			expect(await denied(forged())).toBe('permission-denied');
			// the real flow still works, and a second jump of many games or a huge XP is refused
			await b.gameTransact(leaderboardPath(me.uid), (d) => leaderboardUpdate(d, { me: me.uid, won: true, draw: false, xp: 100 }), 'merge');
			expect(await denied(b.gameSet(leaderboardPath(me.uid), { xpFromGames: 100000 }, true))).toBe('permission-denied');
			expect(await denied(b.gameDelete(leaderboardPath(me.uid)))).toBe('permission-denied');
			expect(await adminGet(leaderboardPath(me.uid))).toMatchObject({ xpFromGames: 100, gamesPlayed: 1 });
		} else {
			await forged(); // today any player can write any numbers into their own row
			expect(await adminGet(leaderboardPath(me.uid))).toMatchObject({ xpFromGames: 999999 });
		}
	});
});
