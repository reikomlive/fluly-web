// Games: GamePlayer, GameChallenge, WordDuelSession and DuelRound (shared_models game, word_duel_session.dart), the transaction bodies of
// WordDuelService and the matchmaking rules of MatchmakingService, written as pure functions over plain documents.
import { builtinWords } from './fallback-words';

type Raw = Record<string, unknown>;
type Ts = { seconds: number; nanoseconds?: number };

export const ROUND_SECONDS = 15;
export const RESULT_SECONDS = 3;
export const COUNTDOWN_SECONDS = 3;
export const WORDS_PER_GAME = 10;
export const LEVELS = [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']] as const;

const isTs = (v: unknown): v is Ts => !!v && typeof v === 'object' && typeof (v as Ts).seconds === 'number';
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown, d = 0): number => (typeof v === 'number' ? Math.trunc(v) : d);
const https = (v: unknown): string | null => (typeof v === 'string' && /^https:\/\//i.test(v) ? v : null);
/** A plain read Timestamp (or a placeholder already) as the write placeholder; null stays null. */
export const tsOut = (v: unknown): { $timestamp: string } | null => (isTs(v) ? { $timestamp: new Date(v.seconds * 1000 + Math.floor((v.nanoseconds ?? 0) / 1e6)).toISOString() } : v && typeof v === 'object' && '$timestamp' in v ? (v as { $timestamp: string }) : null);
const ms = (v: unknown): number | null => (isTs(v) ? v.seconds * 1000 + Math.floor((v.nanoseconds ?? 0) / 1e6) : v && typeof v === 'object' && typeof (v as { $timestamp?: unknown }).$timestamp === 'string' ? Date.parse((v as { $timestamp: string }).$timestamp) : null);
export const nowTs = (now = Date.now()) => ({ $timestamp: new Date(now).toISOString() });

export interface GamePlayer {
	userId: string;
	displayName: string;
	photoUrl: string | null;
	languageLevel: string;
	xp: number;
	gamesWon: number;
	gamesPlayed: number;
	isReady: boolean;
	isConnected: boolean;
	joinedAt: number;
}
export function parsePlayer(m: unknown): GamePlayer | null {
	if (!m || typeof m !== 'object') return null;
	const r = m as Raw;
	const userId = str(r.userId);
	if (!userId) return null;
	return { userId, displayName: str(r.displayName) ?? '', photoUrl: https(r.photoUrl), languageLevel: str(r.languageLevel) ?? 'A1', xp: num(r.xp), gamesWon: num(r.gamesWon), gamesPlayed: num(r.gamesPlayed), isReady: r.isReady === true, isConnected: r.isConnected !== false, joinedAt: num(r.joinedAt) };
}
export function playerDoc(p: { userId: string; displayName: string; photoUrl: string | null; languageLevel: string; xp: number; now?: number }): Raw {
	return { userId: p.userId, displayName: p.displayName, photoUrl: p.photoUrl, languageLevel: p.languageLevel, xp: p.xp, gamesWon: 0, gamesPlayed: 0, isReady: false, isConnected: true, joinedAt: p.now ?? Date.now() };
}

export interface DuelRound {
	roundNumber: number;
	word: string;
	translation: string;
	player1Answer: string | null;
	player2Answer: string | null;
	player1AnsweredAt: number | null;
	player2AnsweredAt: number | null;
	winnerId: string | null;
	isTimeout: boolean;
}
export const roundComplete = (r: DuelRound): boolean => (r.player1Answer !== null && r.player2Answer !== null) || r.isTimeout;
export function parseRound(m: unknown): DuelRound {
	const r = (m ?? {}) as Raw;
	return { roundNumber: num(r.roundNumber), word: str(r.word) ?? '?', translation: str(r.translation) ?? '?', player1Answer: str(r.player1Answer), player2Answer: str(r.player2Answer), player1AnsweredAt: ms(r.player1AnsweredAt), player2AnsweredAt: ms(r.player2AnsweredAt), winnerId: str(r.winnerId), isTimeout: r.isTimeout === true };
}
/** DuelRound.toMap from the raw (read) round, keeping untouched timestamps as timestamps. */
const roundOut = (r: Raw): Raw => ({ roundNumber: r.roundNumber, word: r.word, translation: r.translation, partOfSpeech: r.partOfSpeech ?? null, player1Answer: r.player1Answer ?? null, player2Answer: r.player2Answer ?? null, player1AnsweredAt: tsOut(r.player1AnsweredAt), player2AnsweredAt: tsOut(r.player2AnsweredAt), winnerId: r.winnerId ?? null, isTimeout: r.isTimeout === true });

export type SessionStatus = 'waiting' | 'countdown' | 'active' | 'paused' | 'completed' | 'abandoned' | 'expired';
const STATUSES: SessionStatus[] = ['waiting', 'countdown', 'active', 'paused', 'completed', 'abandoned', 'expired'];
export interface DuelSession {
	sessionId: string;
	status: SessionStatus;
	player1: GamePlayer;
	player2: GamePlayer | null;
	languageCode: string;
	difficultyLevel: string;
	winnerId: string | null;
	rounds: DuelRound[];
	totalRounds: number;
	player1Score: number;
	player2Score: number;
	currentRoundIndex: number;
}
export function parseSession(id: string, m: Raw): DuelSession | null {
	const player1 = parsePlayer(m.player1);
	if (!player1) return null;
	const status = STATUSES.find((s) => s === m.status) ?? 'waiting';
	return { sessionId: str(m.sessionId) ?? id, status, player1, player2: parsePlayer(m.player2), languageCode: str(m.languageCode) ?? 'en', difficultyLevel: str(m.difficultyLevel) ?? 'beginner', winnerId: str(m.winnerId), rounds: Array.isArray(m.rounds) ? m.rounds.map(parseRound) : [], totalRounds: num(m.totalRounds, 10), player1Score: num(m.player1Score), player2Score: num(m.player2Score), currentRoundIndex: num(m.currentRoundIndex) };
}
/** `createSession`: the document `WordDuelSession.toMap` writes. The id comes from Firestore `doc()`. */
export function newSessionDoc(id: string, player1: Raw, languageCode: string, difficultyLevel: string, now = Date.now()): Raw {
	return { sessionId: id, gameType: 'wordDuel', status: 'waiting', player1, player2: null, languageCode, difficultyLevel, createdAt: nowTs(now), startedAt: null, endedAt: null, winnerId: null, xpStake: 50, rounds: [], totalRounds: 10, player1Score: 0, player2Score: 0, currentRoundIndex: 0, countdownSeconds: 3 };
}
export const seedUpdate = (words: Array<{ word: string; translation: string }>): Raw => ({ rounds: words.map((w, i) => ({ roundNumber: i, word: w.word, translation: w.translation, partOfSpeech: null, player1Answer: null, player2Answer: null, player1AnsweredAt: null, player2AnsweredAt: null, winnerId: null, isTimeout: false })), totalRounds: words.length });
export const joinUpdate = (player2: Raw): Raw => ({ player2, status: 'countdown' });

/** The check the screen shows (WordDuelBloc `_onAnswerSubmitted`) and, here, also the one the transaction uses, so the two cannot disagree. */
export function isSmartMatch(input: string, correct: string): boolean {
	const user = input.trim().toLowerCase();
	const right = correct.trim().toLowerCase();
	if (!user || !right) return false;
	if (user === right) return true;
	const punct = /[.,!?-]/g;
	const cleanRight = right.replace(punct, ' ').trim();
	const cleanUser = user.replace(punct, ' ').trim();
	if (cleanUser === cleanRight) return true;
	for (const s of right.split(/[,/|]/)) if (s.trim().replace(punct, '').trim() === cleanUser) return true;
	return cleanRight.split(' ').includes(cleanUser);
}

/** WordDuelService.submitAnswer, inside the transaction. Returns the fields to update, or null when there is nothing to do. */
export function answerUpdate(data: Raw, a: { roundIndex: number; isPlayer1: boolean; answer: string; now: number }): Raw | null {
	const rounds = Array.isArray(data.rounds) ? (data.rounds as Raw[]).map((r) => ({ ...r })) : [];
	const raw = rounds[a.roundIndex];
	if (!raw) return null;
	const p1 = (data.player1 as Raw | undefined)?.userId as string;
	const p2 = (data.player2 as Raw | undefined)?.userId as string | undefined;
	const at = nowTs(a.now);
	const updated: Raw = a.isPlayer1 ? { ...raw, player1Answer: a.answer, player1AnsweredAt: at } : { ...raw, player2Answer: a.answer, player2AnsweredAt: at };
	const correct = (v: unknown) => typeof v === 'string' && isSmartMatch(v, String(raw.translation ?? ''));
	const p1Correct = correct(updated.player1Answer);
	const p2Correct = correct(updated.player2Answer);
	let winner: string | null = null;
	if (p1Correct && p2Correct) winner = (ms(updated.player1AnsweredAt) ?? a.now) <= (ms(updated.player2AnsweredAt) ?? a.now) ? p1 : (p2 ?? p1);
	else if (p1Correct) winner = p1;
	else if (p2Correct) winner = p2 ?? null;
	if (updated.player1Answer != null && updated.player2Answer != null && winner === null) winner = 'draw';
	if (winner !== null) updated.winnerId = winner;
	// a round already decided is not scored twice
	const already = raw.winnerId != null;
	rounds[a.roundIndex] = updated;
	let s1 = num(data.player1Score);
	let s2 = num(data.player2Score);
	if (!already && winner === p1) s1++;
	if (!already && p2 && winner === p2) s2++;
	const total = num(data.totalRounds, 10);
	const last = a.roundIndex >= total - 1;
	const finished = roundComplete(parseRound(updated));
	let status = str(data.status) ?? 'active';
	let winnerId: string | null | undefined;
	if (last && finished) {
		status = 'completed';
		winnerId = s1 > s2 ? p1 : s2 > s1 ? (p2 ?? null) : undefined;
	}
	const out: Raw = { rounds: rounds.map(roundOut), player1Score: s1, player2Score: s2, status };
	if (winnerId) out.winnerId = winnerId;
	if (status === 'completed') out.endedAt = nowTs(a.now);
	return out;
}

export const advanceUpdate = (data: Raw, next: number): Raw | null => (num(data.currentRoundIndex) < next ? { currentRoundIndex: next, status: 'active' } : null);
export function timeoutUpdate(data: Raw, idx: number): Raw | null {
	const rounds = Array.isArray(data.rounds) ? (data.rounds as Raw[]).map((r) => ({ ...r })) : [];
	if (!rounds[idx]) return null;
	rounds[idx] = { ...rounds[idx], isTimeout: true, winnerId: 'draw' };
	return { rounds: rounds.map(roundOut) };
}
export const abandonUpdate = (uid: string, now = Date.now()): Raw => ({ status: 'abandoned', endedAt: nowTs(now), winnerId: null, abandonedBy: uid });

export type Outcome = 'won' | 'lost' | 'draw';
export function outcomeFor(winnerId: string | null, me: string): { outcome: Outcome; xp: number } {
	if (winnerId === null) return { outcome: 'draw', xp: 25 };
	return winnerId === me ? { outcome: 'won', xp: 100 } : { outcome: 'lost', xp: 10 };
}
/** The game's result document (GameResult.toMap) as written to games/results/{uid}. */
export function resultDoc(a: { sessionId: string; me: string; outcome: Outcome; xp: number; opponent: GamePlayer | null; stats: Raw; now?: number }): Raw {
	return { sessionId: a.sessionId, gameType: 'wordDuel', myUserId: a.me, outcome: a.outcome, xpAwarded: a.xp, xpLost: 0, completedAt: nowTs(a.now), opponentId: a.opponent?.userId ?? '', opponentName: a.opponent?.displayName ?? 'Unknown', stats: a.stats };
}
/** MatchmakingService.updateLeaderboard (merge write). */
export function leaderboardUpdate(data: Raw | null, a: { me: string; won: boolean; draw: boolean; xp: number; now?: number }): Raw {
	const d = data ?? {};
	const wins = num(d.wins);
	const losses = num(d.losses);
	const draws = num(d.draws);
	return { userId: a.me, wins: a.won ? wins + 1 : wins, losses: !a.won && !a.draw ? losses + 1 : losses, draws: a.draw ? draws + 1 : draws, xpFromGames: num(d.xpFromGames) + a.xp, winStreak: a.won ? num(d.winStreak) + 1 : 0, gamesPlayed: wins + losses + draws + 1, updatedAt: nowTs(a.now) };
}

/** Flutter's leaderboard size (MatchmakingService.getLeaderboard limit). */
export const LEADERBOARD_LIMIT = 20;
export interface LeaderboardRow {
	userId: string;
	wins: number;
	losses: number;
	draws: number;
	gamesPlayed: number;
	xpFromGames: number;
	winStreak: number;
}
/** The rows of games/{key}/leaderboards as Flutter wrote them; ordered by XP (the query's order), ties by wins then id, so the order never flickers. A row without a numeric XP counts as 0. */
export function leaderboardRows(docs: ReadonlyArray<{ id: string; data: Raw }>): LeaderboardRow[] {
	return docs
		.map(({ id, data }) => ({
			userId: typeof data.userId === 'string' && data.userId !== '' ? data.userId : id,
			wins: num(data.wins),
			losses: num(data.losses),
			draws: num(data.draws),
			gamesPlayed: num(data.gamesPlayed),
			xpFromGames: num(data.xpFromGames),
			winStreak: num(data.winStreak)
		}))
		.sort((a, b) => b.xpFromGames - a.xpFromGames || b.wins - a.wins || (a.userId < b.userId ? -1 : 1));
}

// ---- challenges and the queue ----
export interface GameChallenge {
	challengeId: string;
	fromUserId: string;
	fromDisplayName: string;
	fromPhotoUrl: string | null;
	toUserId: string;
	languageCode: string;
	difficultyLevel: string;
	status: string;
	expiresAt: number;
	sessionId: string | null;
}
export function parseChallenge(m: Raw): GameChallenge | null {
	const challengeId = str(m.challengeId);
	const fromUserId = str(m.fromUserId);
	const toUserId = str(m.toUserId);
	if (!challengeId || !fromUserId || !toUserId) return null;
	return { challengeId, fromUserId, fromDisplayName: str(m.fromDisplayName) ?? '', fromPhotoUrl: https(m.fromPhotoUrl), toUserId, languageCode: str(m.languageCode) ?? 'en', difficultyLevel: str(m.difficultyLevel) ?? 'beginner', status: str(m.status) ?? 'pending', expiresAt: ms(m.expiresAt) ?? 0, sessionId: str(m.sessionId) };
}
export const challengeDoc = (id: string, from: GamePlayer | Raw, toUserId: string, languageCode: string, difficultyLevel: string, now = Date.now()): Raw => {
	const f = from as GamePlayer;
	return { challengeId: id, fromUserId: f.userId, fromDisplayName: f.displayName, fromPhotoUrl: f.photoUrl, toUserId, gameType: 'wordDuel', languageCode, difficultyLevel, status: 'pending', createdAt: nowTs(now), expiresAt: nowTs(now + 60_000), sessionId: null };
};
export const queueDoc = (p: { userId: string; displayName: string }, languageCode: string, difficultyLevel: string, now = Date.now()): Raw => ({ playerId: p.userId, displayName: p.displayName, languageCode, difficultyLevel, status: 'waiting', sessionId: null, joinedAt: nowTs(now), expiresAt: nowTs(now + 30_000) });

// ---- words ----
export interface DuelWord {
	word: string;
	translation: string;
}
/** The learner's saved words for this language that have a translation, unique by word (`_prepareMatchWords` step 1). */
export function vocabularyWords(vocab: ReadonlyArray<{ word: string; translation: string; language: string }>, language: string): DuelWord[] {
	const seen = new Set<string>();
	return vocab
		.filter((v) => v.language.toLowerCase() === language.toLowerCase() && v.translation.trim() !== '' && v.translation !== '...')
		.filter((v) => !seen.has(v.word.toLowerCase()) && !!seen.add(v.word.toLowerCase()))
		.map((v) => ({ word: v.word, translation: v.translation }));
}
/**
 * `_prepareMatchWords`: the learner's vocabulary, then `lessonWords` (already translated), unique by word, shuffled, at most 10.
 * With fewer than 2 words (a game needs two rounds) the built-in list for the language is added.
 */
export function pickWords(vocab: ReadonlyArray<{ word: string; translation: string; language: string }>, language: string, shuffle: <T>(a: T[]) => T[] = (a) => a.sort(() => Math.random() - 0.5), lessonWords: readonly DuelWord[] = []): DuelWord[] {
	const seen = new Set<string>();
	const pool = [...vocabularyWords(vocab, language), ...lessonWords].filter((v) => !seen.has(v.word.toLowerCase()) && !!seen.add(v.word.toLowerCase()));
	const picked = shuffle(pool).slice(0, WORDS_PER_GAME);
	if (picked.length >= 2) return picked;
	for (const f of builtinWords(language)) if (picked.length < WORDS_PER_GAME && !seen.has(f.word.toLowerCase())) picked.push(f);
	return picked;
}
