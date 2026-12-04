// One person's visit to one live room: the Firestore room document (members, bans, join requests, features), the call (LiveKit) and its chat.
// Ports RoomBloc (join, leave, kick, rejoin requests, lock, rename, spotlight, board and YouTube events), JoinRoomScreen._executeJoin,
// RoomGlobalManager (mic, camera, screen share, features, spoken time) and ChatService.
import {
	blockedFromRoom,
	chatPayload,
	grantBoardUpdate,
	joinCheck,
	liveSpeakingEvidence,
	memberToMap,
	myYoutubeRequest,
	needsPassword,
	otherRoomsWithMe,
	parseChatPayload,
	parseRoom,
	participantName,
	passwordOk,
	playYoutubeUpdate,
	roomFeature,
	roomInfoUpdate,
	roomReport,
	stopFeatureUpdate,
	storedMember,
	youtubeRequest,
	youtubeSyncUpdate,
	type ChatRoom,
	type RoomChatMessage,
	type RoomReportReason,
	type RoomFeature
} from '$lib/domain/rooms';
import { getLangCode } from '$lib/domain/language';
import { getBackend, type Backend } from '$lib/firebase/backend';
import { session } from '$lib/state/session.svelte';
import { banFromLiveRoom, fetchLiveKitToken, RoomBannedError, isLiveLimitError, RoomBlockedError, TooManyAttemptsError, WrongPasswordError } from './token';
import { createTransport, LIVEKIT_URL, type LiveParticipant, type RoomTransport } from './transport';

export type RoomPhase = 'loading' | 'missing' | 'lobby' | 'connecting' | 'live' | 'ended';
export type JoinProblem = 'banned' | 'full' | 'blocked' | 'password' | 'throttled' | 'mic' | 'camera' | 'screen' | 'limit' | 'failed' | null;

export class RoomSession {
	room = $state.raw<ChatRoom | null>(null);
	phase = $state<RoomPhase>('loading');
	problem = $state<JoinProblem>(null);
	problemDetail = $state('');
	participants = $state.raw<LiveParticipant[]>([]);
	messages = $state.raw<RoomChatMessage[]>([]);
	micOn = $state(false);
	cameraOn = $state(false);
	screenOn = $state(false);
	/** The browser blocked audio until the person interacts ("Enable room audio"). */
	audioBlocked = $state(false);
	/** Why the call ended: removed by the host, connection lost, or I left. */
	endedBy = $state<'removed' | 'lost' | 'left' | null>(null);
	requestSent = $state(false);
	/** A host or member action that the rules refused or that failed. */
	actionFailed = $state(false);
	/** People I muted for myself (Mutes sheet and participant options); nobody else is affected. */
	locallyMuted = $state.raw<string[]>([]);
	/** The device has two or more cameras ("Flip"); known once the camera has been allowed. */
	canFlip = $state(false);
	facing = $state<'user' | 'environment'>('user');
	/** When the call started here (live statistics). */
	joinedAt = $state<number | null>(null);

	private backend: Backend | null = null;
	private transport: RoomTransport | null = null;
	private stop = () => {};
	private blocked = new Set<string>();
	private chatSeq = 0;
	private rawRoom: Record<string, unknown> | null = null;
	private idToken = '';
	private tokenTimer: ReturnType<typeof setInterval> | null = null;
	private lastHeal = 0;
	private micSince: number | null = null;
	private spokenSeconds = 0;
	private onPageHide = () => this.pageHidden();
	/** close() ran (the page was left): nothing may connect or subscribe after this. */
	private closed = false;
	constructor(readonly roomId: string) {}

	get me(): string {
		return session.user?.uid ?? '';
	}
	get isHost(): boolean {
		return !!this.room && this.room.hostId === this.me;
	}
	get feature(): RoomFeature {
		return this.room ? roomFeature(this.room) : 'none';
	}
	/** The uid whose board is shown, when the whiteboard is on. */
	get boardOwner(): string | null {
		return this.feature === 'whiteboard' ? this.room?.activeFeatureData || null : null;
	}
	get youtubeUrl(): string | null {
		return this.feature === 'youtube' ? this.room?.activeFeatureData || null : null;
	}
	get hasBoardRequest(): boolean {
		return !!this.room?.boardRequests.includes(this.me);
	}
	get hasYoutubeRequest(): boolean {
		return !!this.room && myYoutubeRequest(this.room, this.me) !== null;
	}
	/** The host sees a dot on the menu when somebody asks for something. */
	get pendingRequests(): number {
		const r = this.room;
		return r ? r.boardRequests.length + r.youtubeRequests.length + r.joinRequests.length : 0;
	}
	/** The spotlighted participant, when they are in the call. */
	get spotlight(): LiveParticipant | null {
		const id = this.room?.spotlightedUserId;
		return id ? (this.participants.find((p) => (p.local ? this.me : p.identity) === id) ?? null) : null;
	}
	/** Names for the grid: the room record first, then the LiveKit name. */
	nameOf(p: LiveParticipant): string {
		return participantName(this.room?.members ?? [], p.local ? this.me : p.identity, p.name);
	}
	uidOf(p: LiveParticipant): string {
		return p.local ? this.me : p.identity;
	}
	attachVideo(p: LiveParticipant, el: HTMLVideoElement): () => void {
		return this.transport?.attachVideo(p.identity, el) ?? (() => {});
	}

	async open(): Promise<void> {
		const backend = await getBackend();
		if (this.closed) return; // left before the backend loaded: never subscribe
		this.backend = backend;
		window.addEventListener('pagehide', this.onPageHide);
		this.stop = this.backend.watchRoom(
			this.roomId,
			(d) => {
				if (!d) {
					if (this.phase === 'loading') this.phase = 'missing';
					else if (this.phase === 'live') this.end('lost'); // the host closed the room (Flutter: leaveRoom when the document is gone)
					this.room = null;
					this.rawRoom = null;
					return;
				}
				this.rawRoom = d.data;
				this.room = parseRoom(d.id, d.data);
				if (this.phase === 'loading') this.phase = 'lobby';
				if (this.phase === 'live') this.checkMembership();
			},
			() => {
				if (this.phase === 'loading') this.phase = 'missing';
			}
		);
	}

	/**
	 * A ban made by the host reaches the banned person's app through the room document; the token server also removes them from the call.
	 * Flutter also leaves when the person is no longer in `members`. The web does not: the current rules let any member remove any entry
	 * (backend-patches/firestore-rules-rooms.patch), so that would let anyone end somebody else's call. Instead my entry is written back.
	 */
	private checkMembership(): void {
		const room = this.room;
		if (!room || !this.me) return;
		if (room.bannedUserIds.includes(this.me) && room.hostId !== this.me) return this.end('removed');
		if (!room.members.some((m) => m.uid === this.me) && Date.now() - this.lastHeal > 10_000 && this.backend) {
			this.lastHeal = Date.now();
			void this.backend.joinRoom(this.roomId, this.myMember()).catch(() => {});
		}
	}

	private myMember() {
		return memberToMap({ uid: this.me, displayName: session.profile?.displayName || 'Guest', avatarUrl: session.user?.photoUrl ?? null, joinedAt: Date.now(), isHost: this.room?.hostId === this.me, xp: Number(session.profile?.doc?.xp ?? 0) || 0 });
	}

	close(): void {
		this.closed = true;
		this.stop();
		window.removeEventListener('pagehide', this.onPageHide);
		if (this.phase === 'live' || this.phase === 'connecting') void this.leave();
	}

	/**
	 * The tab is closing or being navigated away: LiveKit sends its own leave (disconnectOnPageLeave), and my entry is removed from the room
	 * document with a keepalive request, since a transaction cannot finish while the page unloads. Flutter does nothing here: its entry stays
	 * until the person joins another room.
	 */
	private pageHidden(): void {
		if (this.phase !== 'live' && this.phase !== 'connecting') return;
		const t = this.transport;
		this.transport = null;
		t?.disconnect();
		const mine = this.rawRoom ? storedMember(this.rawRoom, this.me) : null;
		if (mine && this.idToken && this.backend) this.backend.leaveRoomOnUnload(this.roomId, mine, this.idToken);
		this.finishMic();
		this.end('left');
	}

	private async refreshIdToken(): Promise<void> {
		this.idToken = (await this.backend?.getIdToken().catch(() => null)) ?? this.idToken;
	}

	/** JoinRoomScreen._executeJoin. `typed` is the password the person entered, when the room has one. */
	async join(typed = ''): Promise<void> {
		const room = this.room;
		const backend = this.backend;
		if (!room || !backend || !this.me) return;
		this.problem = null;
		const check = joinCheck(room, this.me);
		if (check !== 'ok') {
			this.problem = check;
			return;
		}
		const code = typed.trim();
		if (this.me !== room.hostId && needsPassword(room) && (code === '' || !passwordOk(room, code))) {
			// legacy rooms are checked here (the code is in the document); new ones only need a code to send, the server checks it
			this.problem = 'password';
			return;
		}
		this.phase = 'connecting';
		// Leaving (Leave, the page closing or being left) while this join is still on its way ends the visit: every step below checks it,
		// so no LiveKit connection and no room entry is left behind.
		const abandoned = () => this.closed || this.phase !== 'connecting';
		try {
			const [mine, theirs] = await Promise.all([backend.getBlockedUsers(this.me), backend.getBlockedUsers(room.hostId), this.leaveOtherRooms(backend, room.id)]);
			if (blockedFromRoom(room, this.me, mine, theirs)) throw new RoomBlockedError();
			this.blocked = new Set(mine);
			const idToken = await backend.getIdToken();
			if (!idToken) throw new Error('User not logged in');
			this.idToken = idToken;
			const token = await fetchLiveKitToken({ roomId: room.id, idToken, password: this.me !== room.hostId && needsPassword(room) ? code : undefined });
			if (abandoned()) return;
			await backend.joinRoom(room.id, this.myMember());
			if (abandoned()) return void backend.leaveRoom(room.id, this.me).catch(() => {});
			const transport = await createTransport();
			if (abandoned()) return void backend.leaveRoom(room.id, this.me).catch(() => {});
			this.transport = transport;
			transport.setBlocked([...this.blocked]);
			transport.onParticipants((l) => {
				this.participants = l;
				const local = l.find((p) => p.local);
				if (local) {
					this.cameraOn = local.cameraOn;
					this.screenOn = local.screenOn; // also when the browser's own "Stop sharing" ends it
				}
			});
			transport.onAudioBlocked((b) => (this.audioBlocked = b));
			transport.onChat((bytes, sender) => {
				if (sender && this.blocked.has(sender)) return;
				const m = parseChatPayload(bytes, sender, this.room?.members ?? []);
				if (m && !this.messages.some((x) => x.id === m.id)) this.messages = [...this.messages, m];
			});
			transport.onDisconnected((why) => {
				if (this.transport === transport) this.end(why);
			});
			await transport.connect(LIVEKIT_URL, token);
			if (abandoned() || this.transport !== transport) {
				if (this.transport === transport) this.transport = null;
				transport.disconnect();
				void backend.leaveRoom(room.id, this.me).catch(() => {});
				return;
			}
			this.phase = 'live';
			this.joinedAt = Date.now();
			// the keepalive leave needs a fresh ID token at hand (they last an hour)
			this.tokenTimer = setInterval(() => void this.refreshIdToken(), 20 * 60_000);
		} catch (e) {
			if (abandoned()) return;
			this.phase = 'lobby';
			const msg = e instanceof Error ? e.message : '';
			if (e instanceof RoomBlockedError) this.problem = 'blocked';
			else if (e instanceof RoomBannedError) this.problem = 'banned';
			else if (e instanceof WrongPasswordError) this.problem = 'password';
			else if (e instanceof TooManyAttemptsError) this.problem = 'throttled';
			else if (msg === 'BANNED_USER') this.problem = 'banned';
			else if (isLiveLimitError(e)) this.problem = 'limit';
			else {
				this.problem = 'failed';
				this.problemDetail = msg;
			}
			const failed = this.transport;
			this.transport = null;
			failed?.disconnect();
			void backend.leaveRoom(room.id, this.me).catch(() => {});
		}
	}

	/**
	 * _onJoinRoom step A: remove me from the other rooms of the list that still have my entry, before joining this one. Best effort, as in
	 * Flutter: a refusal or a slow list does not stop the join (the list is read once, at most 4 seconds).
	 */
	private async leaveOtherRooms(backend: Backend, joining: string): Promise<void> {
		const docs = await new Promise<Array<{ id: string; data: Record<string, unknown> }>>((resolve) => {
			let stop: () => void = () => {};
			const done = (d: Array<{ id: string; data: Record<string, unknown> }>) => {
				clearTimeout(timer);
				queueMicrotask(() => stop());
				resolve(d);
			};
			const timer = setTimeout(() => done([]), 4000);
			stop = backend.watchRooms((d) => done(d), () => done([]));
		});
		await Promise.all(otherRoomsWithMe(docs, this.me, joining).map((id) => backend.leaveRoom(id, this.me).catch(() => {})));
	}

	private end(why: 'removed' | 'lost' | 'left'): void {
		if (this.phase === 'ended') return;
		this.finishMic();
		this.recordSpeaking();
		this.phase = 'ended';
		this.endedBy = why;
		this.micOn = false;
		this.cameraOn = false;
		this.screenOn = false;
		this.participants = [];
		// A ban seen in the room document, or the room being deleted, must also end the LiveKit call: otherwise the microphone stays
		// published and the others are still heard (the token server's own removal is best effort).
		const t = this.transport;
		this.transport = null;
		t?.disconnect();
		if (this.tokenTimer) clearInterval(this.tokenTimer);
		this.tokenTimer = null;
	}

	/** The leave button: disconnect, then remove me from the room document. */
	async leave(): Promise<void> {
		const t = this.transport;
		this.transport = null;
		this.end('left');
		t?.disconnect();
		await this.backend?.leaveRoom(this.roomId, this.me).catch(() => {});
	}

	private finishMic(): void {
		if (this.micSince !== null) this.spokenSeconds += Math.floor((Date.now() - this.micSince) / 1000);
		this.micSince = null;
	}

	/** RoomGlobalManager.leaveRoom: speaking time counts as spoken production evidence (20 seconds or more). */
	private recordSpeaking(): void {
		const room = this.room;
		const seconds = this.spokenSeconds;
		this.spokenSeconds = 0;
		if (!room || !this.me) return;
		const ev = liveSpeakingEvidence({ userId: this.me, language: getLangCode(room.language), roomId: room.id, title: room.title, level: room.level, spokenSeconds: seconds });
		if (ev) void import('../mastery/evidence').then((m) => m.recordEvidence(ev)).catch(() => {});
	}

	async toggleMic(): Promise<void> {
		if (!this.transport) return;
		const next = !this.micOn;
		try {
			await this.transport.setMic(next);
			this.micOn = next;
			if (next) this.micSince = Date.now();
			else this.finishMic();
		} catch {
			this.problem = 'mic';
		}
	}

	/** RoomGlobalManager.toggleCamera */
	async toggleCamera(): Promise<void> {
		if (!this.transport) return;
		const next = !this.cameraOn;
		try {
			await this.transport.setCamera(next);
			this.cameraOn = next;
			if (next && !this.canFlip) this.canFlip = (await this.transport.cameraCount()) > 1;
		} catch {
			this.problem = 'camera';
		}
	}

	/** RoomGlobalManager.toggleScreenShare (web and Android in Flutter). A cancelled picker is not an error. */
	async toggleScreenShare(): Promise<void> {
		if (!this.transport) return;
		const next = !this.screenOn;
		try {
			await this.transport.setScreenShare(next);
			this.screenOn = next;
		} catch (e) {
			if (!(e instanceof DOMException && e.name === 'NotAllowedError')) this.problem = 'screen';
		}
	}

	/** RoomGlobalManager.switchCamera ("Flip"): front and back camera, while the camera is on. */
	async flipCamera(): Promise<void> {
		if (!this.transport || !this.cameraOn) return;
		try {
			this.facing = await this.transport.switchCamera();
		} catch {
			this.problem = 'camera';
		}
	}

	/** The Mutes sheet (only visual in Flutter): here it silences that person for me. */
	toggleLocalMute(uid: string): void {
		this.locallyMuted = this.locallyMuted.includes(uid) ? this.locallyMuted.filter((x) => x !== uid) : [...this.locallyMuted, uid];
		this.transport?.setLocallyMuted(this.locallyMuted);
	}

	/** Spoken time so far in this visit, for the live statistics. */
	spokenSoFar(now = Date.now()): number {
		return this.spokenSeconds + (this.micSince === null ? 0 : (now - this.micSince) / 1000);
	}

	/** ReportRoomEvent. Resolves false when it could not be sent (Flutter ignores the error and shows nothing). */
	async report(reason: RoomReportReason, description: string): Promise<boolean> {
		if (!this.backend || !this.me) return false;
		try {
			await this.backend.reportRoom(roomReport(this.roomId, this.me, reason, description));
			return true;
		} catch {
			return false;
		}
	}

	async enableAudio(): Promise<void> {
		await this.transport?.startAudio().catch(() => {});
	}

	async send(text: string): Promise<void> {
		const t = text.trim();
		if (!t || !this.transport) return;
		const m: RoomChatMessage = { id: `${this.me}-${Date.now()}-${this.chatSeq++}`, senderId: this.me, senderName: session.profile?.displayName || 'Me', text: t.slice(0, 1000), createdAt: Date.now() };
		this.messages = [...this.messages, m];
		await this.transport.sendChat(chatPayload(m)).catch(() => {});
	}

	/** Banned people ask the host to let them back in (RequestRejoinEvent: {uid, displayName, avatarUrl, timestamp}). */
	async requestEntry(): Promise<void> {
		if (!this.backend || !this.me) return;
		await this.backend.requestRejoin(this.roomId, { uid: this.me, displayName: session.profile?.displayName || 'Guest', avatarUrl: session.user?.photoUrl ?? null, timestamp: Date.now() });
		this.requestSent = true;
	}

	/** The host removes and bans someone, then asks the token server to cut them from the call (and revoke their token). */
	async kick(uid: string): Promise<boolean> {
		if (!this.backend || !this.isHost) return false;
		await this.backend.kickFromRoom(this.roomId, uid);
		try {
			const idToken = await this.backend.getIdToken();
			if (idToken) await banFromLiveRoom({ roomId: this.roomId, targetUid: uid, idToken });
		} catch {
			return false;
		}
		return true;
	}

	resolveRequest(uid: string, approve: boolean): Promise<void> {
		return this.backend ? this.backend.resolveRejoin(this.roomId, uid, approve) : Promise.resolve();
	}

	/** LeaveConfirmDialog: the host ends the session for everyone (DeleteRoomEvent), anybody else leaves. */
	endCall(): Promise<void> {
		return this.isHost ? this.closeRoom() : this.leave();
	}

	async closeRoom(): Promise<void> {
		await this.leave();
		await this.backend?.deleteRoom(this.roomId).catch(() => {});
	}

	/** Every room write below goes through here: the rules decide, a refusal shows a message (Flutter ignores the error). */
	private async write(fields: Record<string, unknown>, arrays?: Parameters<Backend['updateRoom']>[2]): Promise<boolean> {
		if (!this.backend) return false;
		this.actionFailed = false;
		try {
			await this.backend.updateRoom(this.roomId, fields, arrays);
			return true;
		} catch {
			this.actionFailed = true;
			return false;
		}
	}

	// ---- host tools ----
	/** UpdateRoomInfoEvent (host only, by the rules). */
	rename(title: string, description: string): Promise<boolean> {
		const upd = roomInfoUpdate(title, description);
		return upd ? this.write(upd) : Promise.resolve(false);
	}
	/** ToggleRoomLockEvent, "Pause" / "Resume": `isPrivate` hides the room from the list (host only, by the rules). */
	setLocked(locked: boolean): Promise<boolean> {
		return this.write({ isPrivate: locked });
	}
	/** ToggleSpotlightEvent: null removes it. */
	setSpotlight(uid: string | null): Promise<boolean> {
		return this.write({ spotlightedUserId: uid });
	}
	/** GrantBoardAccessEvent: also the host's "My Board". */
	grantBoard(uid: string): Promise<boolean> {
		const u = grantBoardUpdate(uid);
		return this.write(u.fields, { remove: u.remove });
	}
	/** StopBoardSharingEvent (host, or the person whose board it is) and StopYouTubeEvent (host). */
	stopFeature(): Promise<boolean> {
		return this.write(stopFeatureUpdate());
	}
	/** PlayYouTubeVideoEvent, with the accepted request removed when there is one. */
	playYoutube(url: string, request?: Record<string, unknown>): Promise<boolean> {
		return this.write(playYoutubeUpdate(url), request ? { remove: { youtubeRequests: [request] } } : undefined);
	}
	/** SyncYouTubeStateEvent, sent by the host's player on play, pause and seek. */
	syncYoutube(status: 'playing' | 'paused', seconds: number): Promise<boolean> {
		return this.isHost ? this.write(youtubeSyncUpdate(status, seconds)) : Promise.resolve(false);
	}

	// ---- member requests ----
	/** RequestBoardAccessEvent / CancelBoardRequestEvent */
	toggleBoardRequest(): Promise<boolean> {
		return this.hasBoardRequest ? this.write({}, { remove: { boardRequests: [this.me] } }) : this.write({}, { union: { boardRequests: [this.me] } });
	}
	/** RequestYouTubeAccessEvent */
	requestYoutube(url: string): Promise<boolean> {
		return this.write({}, { union: { youtubeRequests: [youtubeRequest(this.me, url.trim())] } });
	}
	/** CancelYouTubeRequestEvent: arrayRemove of my request exactly as stored. */
	cancelYoutubeRequest(): Promise<boolean> {
		const mine = this.room && myYoutubeRequest(this.room, this.me);
		return mine ? this.write({}, { remove: { youtubeRequests: [mine] } }) : Promise.resolve(false);
	}
}
