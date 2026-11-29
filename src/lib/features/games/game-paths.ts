export const DUEL_KEY = 'wordDuel'; // GameType.wordDuel.firestoreKey (the enum name)
export const sessionsCol = 'games/word_duel_sessions/active';
export const sessionPath = (id: string) => `${sessionsCol}/${id}`;
export const queueCol = `games/${DUEL_KEY}/matchmaking_queue`;
export const challengesCol = `games/${DUEL_KEY}/challenges`;
export const leaderboardPath = (uid: string) => `games/${DUEL_KEY}/leaderboards/${uid}`;
export const resultPath = (uid: string, sessionId: string) => `games/results/${uid}/${sessionId}`;
