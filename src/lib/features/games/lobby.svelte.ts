// GameLobbyBloc + MatchmakingService for Word Duel: incoming challenges, sending one, and quick match through the queue.
import { challengeDoc, newSessionDoc, parseChallenge, queueDoc, type GameChallenge } from '$lib/domain/games';
import { getBackend, type Backend } from '$lib/firebase/backend';
import { asPlayer } from './me';
import { challengesCol, queueCol, sessionPath, sessionsCol } from './game-paths';

export type LobbyStatus = 'idle' | 'sending' | 'waiting' | 'matchmaking' | 'going' | 'error';

export class Lobby {
	status = $state<LobbyStatus>('idle');
	incoming = $state.raw<GameChallenge[]>([]);
	sent = $state.raw<GameChallenge | null>(null);
	/** Set when a game is ready: navigate to /games/word-duel?session=<id>. */
	sessionId = $state<string | null>(null);
	error = $state('');
	private backend: Backend | null = null;
	private me = '';
	private stops: Array<() => void> = [];
	private stopSent = () => {};
	private stopQueue = () => {};

	async init(uid: string): Promise<void> {
		this.me = uid;
		this.backend = await getBackend();
		this.stops.push(
			this.backend.gameWatchQuery(challengesCol, [['toUserId', '==', uid], ['status', '==', 'pending'], ['expiresAt', '>', { $timestamp: new Date().toISOString() }]], (docs) => {
				this.incoming = docs.map((d) => parseChallenge(d.data)).filter((c): c is GameChallenge => c !== null && c.expiresAt > Date.now());
			})
		);
	}

	dispose(): void {
		this.stops.forEach((s) => s());
		this.stops = [];
		this.stopSent();
		this.stopQueue();
		if (this.status === 'matchmaking') void this.leaveQueue();
	}

	private async newSession(player1: Record<string, unknown>, lang: string, level: string): Promise<string> {
		const b = this.backend!;
		const id = await b.gameNewId(sessionsCol);
		await b.gameSet(sessionPath(id), newSessionDoc(id, player1, lang, level));
		return id;
	}

	async challenge(from: Record<string, unknown>, toUserId: string, lang: string, level: string): Promise<void> {
		const b = this.backend;
		if (!b) return;
		this.status = 'sending';
		this.error = '';
		try {
			const id = await b.gameNewId(challengesCol);
			await b.gameSet(`${challengesCol}/${id}`, challengeDoc(id, asPlayer(from), toUserId, lang, level));
			this.stopSent();
			this.stopSent = b.gameWatch(`${challengesCol}/${id}`, (d) => {
				const c = d ? parseChallenge(d) : null;
				if (!c) return;
				this.sent = c;
				if (c.status === 'accepted' && c.sessionId) {
					this.stopSent();
					this.sessionId = c.sessionId;
					this.status = 'going';
				} else if (c.status === 'declined' || c.status === 'expired') {
					this.stopSent();
					this.sent = null;
					this.status = 'idle';
					this.error = c.status === 'declined' ? 'Challenge was declined' : 'Challenge expired';
				}
			});
			this.status = 'waiting';
		} catch {
			this.status = 'error';
			this.error = 'Failed to send challenge.';
		}
	}

	async cancelChallenge(): Promise<void> {
		const c = this.sent;
		this.stopSent();
		this.sent = null;
		this.status = 'idle';
		if (c) await this.backend?.gameUpdate(`${challengesCol}/${c.challengeId}`, { status: 'cancelled' }).catch(() => {});
	}

	async accept(c: GameChallenge, me: Record<string, unknown>): Promise<void> {
		const b = this.backend;
		if (!b) return;
		try {
			const id = await this.newSession(me, c.languageCode, c.difficultyLevel);
			await b.gameUpdate(`${challengesCol}/${c.challengeId}`, { status: 'accepted', sessionId: id });
			this.sessionId = id;
			this.status = 'going';
		} catch {
			this.status = 'error';
			this.error = 'Failed to accept challenge.';
		}
	}

	async decline(c: GameChallenge): Promise<void> {
		this.incoming = this.incoming.filter((x) => x.challengeId !== c.challengeId);
		await this.backend?.gameUpdate(`${challengesCol}/${c.challengeId}`, { status: 'declined' }).catch(() => {});
	}

	/** joinMatchmakingQueue: claim a waiting entry of the same language and level, or write mine and a session, and wait to be claimed. */
	async quickMatch(me: Record<string, unknown>, lang: string, level: string): Promise<void> {
		const b = this.backend;
		if (!b || this.status === 'matchmaking') return;
		this.status = 'matchmaking';
		this.error = '';
		const player = asPlayer(me);
		try {
			const waiting = await b.gameQuery(queueCol, [['languageCode', '==', lang], ['difficultyLevel', '==', level], ['status', '==', 'waiting'], ['expiresAt', '>', { $timestamp: new Date().toISOString() }]], 5);
			const waiter = waiting.find((w) => w.data.playerId !== player.userId && typeof w.data.sessionId === 'string');
			if (waiter) {
				await b.gameUpdate(`${queueCol}/${waiter.id}`, { status: 'matched', matchedId: player.userId, matchedAt: { $timestamp: new Date().toISOString() } });
				this.sessionId = waiter.data.sessionId as string;
				this.status = 'going';
				return;
			}
			await b.gameSet(`${queueCol}/${player.userId}`, queueDoc(player, lang, level));
			const id = await this.newSession(me, lang, level);
			await b.gameUpdate(`${queueCol}/${player.userId}`, { sessionId: id });
			this.stopQueue();
			this.stopQueue = b.gameWatch(`${queueCol}/${player.userId}`, (e) => {
				if (e && e.status === 'matched' && typeof e.sessionId === 'string') {
					this.stopQueue();
					void this.leaveQueue();
					this.sessionId = e.sessionId;
					this.status = 'going';
				}
			});
		} catch {
			this.status = 'error';
			this.error = 'Matchmaking failed.';
		}
	}

	async leaveQueue(): Promise<void> {
		this.stopQueue();
		if (this.status === 'matchmaking') this.status = 'idle';
		await this.backend?.gameDelete(`${queueCol}/${this.me}`).catch(() => {});
	}
}
