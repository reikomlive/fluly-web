// WordDuelBloc: one player's side of a duel, driven by the session document.
import { advanceUpdate, abandonUpdate, answerUpdate, COUNTDOWN_SECONDS, isSmartMatch, leaderboardUpdate, nowTs, outcomeFor, parseSession, pickWords, vocabularyWords, WORDS_PER_GAME, resultDoc, ROUND_SECONDS, RESULT_SECONDS, seedUpdate, timeoutUpdate, joinUpdate, type DuelSession } from '$lib/domain/games';
import { getBackend, type Backend } from '$lib/firebase/backend';
import { loadVocabulary } from '../vocab/vocabulary-service';
import { duelLessonWords, realSources } from './fallback-words';
import { leaderboardPath, resultPath, sessionPath } from './game-paths';

export type DuelPhase = 'loading' | 'waiting' | 'countdown' | 'round' | 'roundResult' | 'over' | 'abandoned' | 'error';
export interface DuelResult {
	outcome: 'won' | 'lost' | 'draw';
	xpAwarded: number;
	opponentName: string;
	myScore: number;
	opponentScore: number;
}

export class DuelGame {
	phase = $state<DuelPhase>('loading');
	session = $state.raw<DuelSession | null>(null);
	countdown = $state(COUNTDOWN_SECONDS);
	timeLeft = $state(ROUND_SECONDS);
	answered = $state(false);
	myAnswerCorrect = $state(false);
	result = $state.raw<DuelResult | null>(null);
	error = $state('');
	private backend: Backend | null = null;
	private stop = () => {};
	private timers: Array<ReturnType<typeof setInterval | typeof setTimeout>> = [];
	private completing = false;
	constructor(readonly sessionId: string, readonly me: string) {}

	get isPlayer1(): boolean {
		return this.session?.player1.userId === this.me;
	}
	get myScore(): number {
		return this.isPlayer1 ? (this.session?.player1Score ?? 0) : (this.session?.player2Score ?? 0);
	}
	get opponentScore(): number {
		return this.isPlayer1 ? (this.session?.player2Score ?? 0) : (this.session?.player1Score ?? 0);
	}
	get opponent() {
		return this.isPlayer1 ? this.session?.player2 : this.session?.player1;
	}
	get round() {
		const s = this.session;
		return s ? (s.rounds[s.currentRoundIndex] ?? null) : null;
	}

	async start(joinAs: Record<string, unknown>): Promise<void> {
		const b = (this.backend = await getBackend());
		try {
			const first = await b.gameGet(sessionPath(this.sessionId));
			const s = first ? parseSession(this.sessionId, first) : null;
			if (!s) throw new Error('missing');
			if (s.player1.userId === this.me && s.rounds.length === 0) {
				const vocab = await loadVocabulary(b, this.me).catch(() => []);
				// Vocabulary first; with fewer than 10 words, lesson words (translated); the built-in list only when that leaves under 2.
				const mine = vocabularyWords(vocab, s.languageCode);
				const lesson = mine.length >= WORDS_PER_GAME ? [] : await duelLessonWords(realSources(b), this.me, s.languageCode, s.difficultyLevel, new Set(mine.map((w) => w.word.toLowerCase())), WORDS_PER_GAME - mine.length).catch(() => []);
				const words = pickWords(vocab, s.languageCode, undefined, lesson);
				if (words.length < 2) {
					await b.gameUpdate(sessionPath(this.sessionId), abandonUpdate(this.me)).catch(() => {});
					this.error = 'Add some words to your vocabulary first.';
					this.phase = 'error';
					return;
				}
				await b.gameUpdate(sessionPath(this.sessionId), seedUpdate(words));
			} else if (s.player1.userId !== this.me && s.player2 === null) {
				await b.gameUpdate(sessionPath(this.sessionId), joinUpdate(joinAs));
			}
			this.stop = b.gameWatch(sessionPath(this.sessionId), (d) => {
				const ses = d ? parseSession(this.sessionId, d) : null;
				if (ses) void this.onSession(ses);
			});
		} catch {
			this.error = 'This game is not available.';
			this.phase = 'error';
		}
	}

	dispose(): void {
		this.stop();
		this.clear();
	}
	private clear(): void {
		this.timers.forEach((t) => {
			clearInterval(t as never);
			clearTimeout(t as never);
		});
		this.timers = [];
	}

	private async onSession(s: DuelSession): Promise<void> {
		const prev = this.session;
		this.session = s;
		switch (s.status) {
			case 'waiting':
				this.phase = 'waiting';
				break;
			case 'countdown':
				if (this.phase !== 'countdown') this.startCountdown();
				break;
			case 'active': {
				const fresh = this.phase !== 'round' && this.phase !== 'roundResult';
				if (fresh || s.currentRoundIndex > (prev?.currentRoundIndex ?? -1)) this.startRound(s);
				break;
			}
			case 'completed':
				this.clear();
				await this.complete(s);
				break;
			case 'abandoned':
				this.clear();
				this.phase = 'abandoned';
				break;
		}
	}

	private startCountdown(): void {
		this.clear();
		this.phase = 'countdown';
		let n = COUNTDOWN_SECONDS;
		this.countdown = n;
		const t = setInterval(() => {
			n--;
			if (n <= 0) {
				clearInterval(t);
				void this.backend?.gameUpdate(sessionPath(this.sessionId), { status: 'active', startedAt: nowTs() }).catch(() => {});
				return;
			}
			this.countdown = n;
		}, 1000);
		this.timers.push(t);
	}

	private startRound(s: DuelSession): void {
		this.clear();
		this.phase = 'round';
		this.answered = false;
		this.myAnswerCorrect = false;
		this.timeLeft = ROUND_SECONDS;
		const idx = s.currentRoundIndex;
		const t = setInterval(() => {
			this.timeLeft--;
			if (this.timeLeft <= 0) {
				clearInterval(t);
				if (!this.answered) void this.timeout(idx);
			}
		}, 1000);
		this.timers.push(t);
	}

	async submit(answer: string): Promise<void> {
		const s = this.session;
		const r = this.round;
		const b = this.backend;
		if (!s || !r || !b || this.answered || this.phase !== 'round' || answer.trim() === '') return;
		this.answered = true;
		this.myAnswerCorrect = isSmartMatch(answer, r.translation);
		const idx = s.currentRoundIndex;
		const isP1 = this.isPlayer1;
		await b.gameTransact(sessionPath(this.sessionId), (d) => (d ? answerUpdate(d, { roundIndex: idx, isPlayer1: isP1, answer, now: Date.now() }) : null)).catch(() => {});
		this.scheduleNext(idx);
	}

	private async timeout(idx: number): Promise<void> {
		await this.backend?.gameTransact(sessionPath(this.sessionId), (d) => (d ? timeoutUpdate(d, idx) : null)).catch(() => {});
		this.phase = 'roundResult';
		this.scheduleNext(idx);
	}

	private scheduleNext(idx: number): void {
		const t = setTimeout(() => {
			const next = idx + 1;
			if (next >= (this.session?.totalRounds ?? 0)) return;
			void this.backend?.gameTransact(sessionPath(this.sessionId), (d) => (d ? advanceUpdate(d, next) : null)).catch(() => {});
		}, RESULT_SECONDS * 1000);
		this.timers.push(t);
	}

	async abandon(): Promise<void> {
		this.clear();
		if (this.session && this.session.status !== 'completed') await this.backend?.gameUpdate(sessionPath(this.sessionId), abandonUpdate(this.me)).catch(() => {});
		this.phase = 'abandoned';
	}

	/** completeSession: XP, leaderboard and the result document, once per player and session (the result document id is the session id). */
	private async complete(s: DuelSession): Promise<void> {
		const b = this.backend;
		if (!b || this.completing) return;
		this.completing = true;
		const { outcome, xp } = outcomeFor(s.winnerId, this.me);
		const opponent = this.opponent ?? null;
		const rp = resultPath(this.me, s.sessionId);
		const done = await b.gameGet(rp).catch(() => null);
		if (!done) {
			try {
				await b.gameSet(rp, resultDoc({ sessionId: s.sessionId, me: this.me, outcome, xp, opponent, stats: { myScore: this.myScore, opponentScore: this.opponentScore, totalRounds: s.totalRounds } }));
				await b.addXp(this.me, xp);
				await b.gameTransact(leaderboardPath(this.me), (d) => leaderboardUpdate(d, { me: this.me, won: outcome === 'won', draw: outcome === 'draw', xp }), 'merge');
			} catch {
				// the result screen still shows the game
			}
		}
		this.result = { outcome, xpAwarded: xp, opponentName: opponent?.displayName ?? '', myScore: this.myScore, opponentScore: this.opponentScore };
		this.phase = 'over';
	}
}
