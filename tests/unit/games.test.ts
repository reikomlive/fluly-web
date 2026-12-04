import { describe, expect, it } from 'vitest';
import { abandonUpdate, advanceUpdate, answerUpdate, isSmartMatch, leaderboardUpdate, outcomeFor, parseChallenge, parseSession, pickWords, seedUpdate, timeoutUpdate } from '../../src/lib/domain/games';

const T0 = 1_800_000_000_000;
const p = (id: string) => ({ userId: id, displayName: id, photoUrl: null, languageLevel: 'A1', xp: 0, gamesWon: 0, gamesPlayed: 0, isReady: false, isConnected: true, joinedAt: 1 });
const session = (o: Record<string, unknown> = {}): Record<string, any> => ({ sessionId: 's', status: 'active', player1: p('a'), player2: p('b'), languageCode: 'fr', difficultyLevel: 'beginner', ...seedUpdate([{ word: 'maison', translation: 'House' }, { word: 'chat', translation: 'Cat, kitty' }]), player1Score: 0, player2Score: 0, currentRoundIndex: 0, ...o });
const apply = (d: Record<string, unknown>, u: Record<string, unknown> | null) => ({ ...d, ...(u ?? {}) });

describe('word duel answers', () => {
	it('smart match: case, punctuation, synonyms, single words of a phrase', () => {
		expect(isSmartMatch(' HOUSE ', 'house')).toBe(true);
		expect(isSmartMatch('kitty', 'Cat, kitty')).toBe(true);
		expect(isSmartMatch('cat', 'cat/kitty')).toBe(true);
		expect(isSmartMatch('thank', 'thank you')).toBe(true);
		expect(isSmartMatch('dog', 'house')).toBe(false);
		expect(isSmartMatch('', 'house')).toBe(false);
	});
	it('the first correct answer wins the round; the loser answering later does not take it back', () => {
		let d = session();
		d = apply(d, answerUpdate(d, { roundIndex: 0, isPlayer1: false, answer: 'house', now: T0 }));
		expect(d).toMatchObject({ player2Score: 1, player1Score: 0, status: 'active' });
		d = apply(d, answerUpdate(d, { roundIndex: 0, isPlayer1: true, answer: 'house', now: T0 + 500 }));
		expect(d).toMatchObject({ player2Score: 1, player1Score: 0 });
		expect(((d.rounds as Array<Record<string, unknown>>)[0]).winnerId).toBe('b');
	});
	it('two wrong answers are a draw; existing timestamps are written back as timestamps', () => {
		let d = session();
		d = apply(d, answerUpdate(d, { roundIndex: 0, isPlayer1: true, answer: 'x', now: T0 }));
		d.rounds = (d.rounds as Array<Record<string, unknown>>).map((r) => ({ ...r, player1AnsweredAt: { seconds: T0 / 1000, nanoseconds: 0 } }));
		const u = answerUpdate(d, { roundIndex: 0, isPlayer1: false, answer: 'y', now: T0 + 1 })!;
		const r0 = (u.rounds as Array<Record<string, unknown>>)[0];
		expect(r0.winnerId).toBe('draw');
		expect(r0.player1AnsweredAt).toEqual({ $timestamp: new Date(T0).toISOString() });
	});
	it('the last finished round completes the game; the higher score wins; a tie has no winner', () => {
		let d = session({ currentRoundIndex: 1, player1Score: 1 });
		d = apply(d, answerUpdate(d, { roundIndex: 1, isPlayer1: true, answer: 'cat', now: T0 }));
		d = apply(d, answerUpdate(d, { roundIndex: 1, isPlayer1: false, answer: 'dog', now: T0 + 1 }));
		expect(d).toMatchObject({ status: 'completed', winnerId: 'a', player1Score: 2 });
		let t = session({ currentRoundIndex: 1, player1Score: 1, player2Score: 1 });
		t = apply(t, answerUpdate(t, { roundIndex: 1, isPlayer1: true, answer: 'no', now: T0 }));
		t = apply(t, answerUpdate(t, { roundIndex: 1, isPlayer1: false, answer: 'no', now: T0 + 1 }));
		expect(t.status).toBe('completed');
		expect(t.winnerId).toBeUndefined();
		expect(answerUpdate(session(), { roundIndex: 9, isPlayer1: true, answer: 'x', now: T0 })).toBeNull();
	});
	it('advance only moves forward; timeout marks a draw; abandon', () => {
		expect(advanceUpdate({ currentRoundIndex: 0 }, 1)).toEqual({ currentRoundIndex: 1, status: 'active' });
		expect(advanceUpdate({ currentRoundIndex: 1 }, 1)).toBeNull();
		const t = timeoutUpdate(session(), 0)!;
		expect((t.rounds as Array<Record<string, unknown>>)[0]).toMatchObject({ isTimeout: true, winnerId: 'draw' });
		expect(abandonUpdate('a', T0)).toMatchObject({ status: 'abandoned', abandonedBy: 'a', winnerId: null });
	});
});

describe('results, leaderboard, parsing, words', () => {
	it('XP: win 100, draw 25, loss 10; the leaderboard row', () => {
		expect(outcomeFor('a', 'a')).toEqual({ outcome: 'won', xp: 100 });
		expect(outcomeFor(null, 'a')).toEqual({ outcome: 'draw', xp: 25 });
		expect(outcomeFor('b', 'a')).toEqual({ outcome: 'lost', xp: 10 });
		expect(leaderboardUpdate({ wins: 2, losses: 1, draws: 0, xpFromGames: 210, winStreak: 2 }, { me: 'a', won: true, draw: false, xp: 100, now: T0 })).toMatchObject({ wins: 3, losses: 1, xpFromGames: 310, winStreak: 3, gamesPlayed: 4 });
		expect(leaderboardUpdate(null, { me: 'a', won: false, draw: false, xp: 10 })).toMatchObject({ losses: 1, winStreak: 0, gamesPlayed: 1 });
	});
	it('parses a session and a challenge', () => {
		expect(parseSession('s', session())).toMatchObject({ status: 'active', totalRounds: 2, player2: { userId: 'b' } });
		expect(parseSession('s', { status: 'active' })).toBeNull();
		expect(parseChallenge({ challengeId: 'c', fromUserId: 'a', toUserId: 'b', expiresAt: { seconds: 5 } })).toMatchObject({ status: 'pending', expiresAt: 5000 });
		expect(parseChallenge({})).toBeNull();
	});
	it('words: this language, translated, unique; a small fallback for fr, es, de', () => {
		const v = [{ word: 'a', translation: 'x', language: 'fr' }, { word: 'A', translation: 'y', language: 'fr' }, { word: 'b', translation: '...', language: 'fr' }, { word: 'c', translation: 'z', language: 'es' }];
		expect(pickWords(v, 'fr', (a) => a).map((w) => w.word)).toEqual(['a', 'Maintenant', 'Toujours', 'Maison']); // one word is not a game: the built-in list follows
		expect(pickWords([], 'fr').length).toBe(3);
		expect(pickWords([], 'ja').map((w) => w.word)).toEqual(['Learn', 'Success', 'Game']);
		const many = Array.from({ length: 30 }, (_, i) => ({ word: `w${i}`, translation: 't', language: 'fr' }));
		expect(pickWords(many, 'fr')).toHaveLength(10);
	});
});
