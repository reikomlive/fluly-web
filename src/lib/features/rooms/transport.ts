// The call itself. The LiveKit JS SDK (about 2 MB unminified) is imported only here and only when a person joins a room, so it is never in the
// first load of any page. In the e2e build a fake transport stands in, so no WebRTC server is needed.
// Ports what RoomGlobalManager (mic, camera, screen share) and LiveRoomOverlay / ParticipantTile (grid, blocked people, audio unlock) do with LiveKit.
export interface LiveParticipant {
	identity: string;
	name: string;
	speaking: boolean;
	micOn: boolean;
	cameraOn: boolean;
	screenOn: boolean;
	local: boolean;
	/** The track the tile shows (ParticipantTile._getBestVideoTrack: a screen share first, then an unmuted camera), or null for the avatar. */
	video: string | null;
}
export interface RoomTransport {
	connect(url: string, token: string): Promise<void>;
	disconnect(): void;
	setMic(on: boolean): Promise<void>;
	setCamera(on: boolean): Promise<void>;
	setScreenShare(on: boolean): Promise<void>;
	/** RoomGlobalManager.switchCamera: front to back and back. Resolves with the side now used; rejects without a camera track. */
	switchCamera(): Promise<'user' | 'environment'>;
	/** How many cameras the device has (known after the camera permission): "Flip" is shown when there are two or more. */
	cameraCount(): Promise<number>;
	/** People muted for me only (the Mutes sheet): their audio plays at volume 0 here; nothing changes for anyone else. */
	setLocallyMuted(identities: string[]): void;
	sendChat(payload: Uint8Array): Promise<void>;
	/** Shows the participant's current video track in `el`; returns the function that detaches it. */
	attachVideo(identity: string, el: HTMLVideoElement): () => void;
	/** People I blocked: their audio and video are not received (LiveRoomOverlay._applyBlocks). */
	setBlocked(identities: string[]): void;
	/** Browsers block audio until the person interacts: then the room shows "Enable room audio" (room.canPlaybackAudio). */
	startAudio(): Promise<void>;
	onAudioBlocked(cb: (blocked: boolean) => void): void;
	onParticipants(cb: (list: LiveParticipant[]) => void): void;
	onChat(cb: (bytes: Uint8Array, senderIdentity: string | undefined) => void): void;
	onDisconnected(cb: (reason: 'left' | 'removed' | 'lost') => void): void;
}

export const LIVEKIT_URL = 'wss://linguaflowy-rth2eg9w.livekit.cloud';

export async function createTransport(): Promise<RoomTransport> {
	if (import.meta.env.MODE === 'e2e') return (await import('./fake-transport')).createFakeTransport();
	const lk = await import('livekit-client');
	// Flutter's Room() defaults. disconnectOnPageLeave (the default) also sends LiveKit's leave when the tab closes.
	const room = new lk.Room({ adaptiveStream: false, dynacast: false, disconnectOnPageLeave: true });
	let participantsCb: (l: LiveParticipant[]) => void = () => {};
	let chatCb: (b: Uint8Array, s: string | undefined) => void = () => {};
	let disconnectedCb: (r: 'left' | 'removed' | 'lost') => void = () => {};
	let audioCb: (blocked: boolean) => void = () => {};
	let leaving = false;
	let blocked = new Set<string>();
	let muted = new Set<string>();
	let facing: 'user' | 'environment' = 'user';
	type P = import('livekit-client').Participant;

	const bestVideo = (p: P) => {
		const pubs = [...p.videoTrackPublications.values()];
		const screen = pubs.find((x) => x.source === lk.Track.Source.ScreenShare && x.track && !x.isMuted);
		if (screen) return screen;
		return pubs.find((x) => x.source === lk.Track.Source.Camera && x.track && !x.isMuted) ?? null;
	};
	const find = (identity: string): P | undefined => (room.localParticipant.identity === identity ? room.localParticipant : [...room.remoteParticipants.values()].find((p) => p.identity === identity));
	const snapshot = () => {
		const all: P[] = [room.localParticipant, ...[...room.remoteParticipants.values()].filter((p) => !blocked.has(p.identity))];
		participantsCb(
			all.map((p) => ({
				identity: p.identity,
				name: p.name ?? '',
				speaking: p.isSpeaking,
				micOn: p.isMicrophoneEnabled,
				cameraOn: p.isCameraEnabled,
				screenOn: p.isScreenShareEnabled,
				local: p === room.localParticipant,
				video: bestVideo(p)?.trackSid ?? null
			}))
		);
	};
	const applyMutes = () => {
		for (const p of room.remoteParticipants.values()) {
			const v = muted.has(p.identity) ? 0 : 1;
			p.setVolume(v, lk.Track.Source.Microphone);
			p.setVolume(v, lk.Track.Source.ScreenShareAudio);
		}
	};
	const applyBlocks = () => {
		for (const p of room.remoteParticipants.values()) for (const pub of p.trackPublications.values()) pub.setSubscribed(!blocked.has(p.identity));
	};
	for (const ev of [
		lk.RoomEvent.ParticipantConnected,
		lk.RoomEvent.ParticipantDisconnected,
		lk.RoomEvent.ActiveSpeakersChanged,
		lk.RoomEvent.TrackMuted,
		lk.RoomEvent.TrackUnmuted,
		lk.RoomEvent.LocalTrackPublished,
		lk.RoomEvent.LocalTrackUnpublished,
		lk.RoomEvent.TrackSubscribed,
		lk.RoomEvent.TrackUnsubscribed,
		lk.RoomEvent.ParticipantNameChanged
	])
		room.on(ev, snapshot);
	room.on(lk.RoomEvent.DataReceived, (data, participant) => chatCb(data, participant?.identity));
	room.on(lk.RoomEvent.TrackPublished, (pub, participant) => {
		if (blocked.has(participant.identity)) pub.setSubscribed(false);
	});
	// Remote audio is attached to hidden <audio> elements: nothing is heard otherwise. Video is attached by the tiles (attachVideo).
	room.on(lk.RoomEvent.TrackSubscribed, (track, pub, participant) => {
		if (blocked.has(participant.identity)) return void pub.setSubscribed(false);
		if (track.kind === lk.Track.Kind.Audio) {
			document.body.appendChild(track.attach()).setAttribute('data-livekit-audio', '');
			applyMutes();
		}
	});
	room.on(lk.RoomEvent.TrackUnsubscribed, (track) => {
		if (track.kind === lk.Track.Kind.Audio) track.detach().forEach((el) => el.remove());
	});
	room.on(lk.RoomEvent.AudioPlaybackStatusChanged, () => audioCb(!room.canPlaybackAudio));
	room.on(lk.RoomEvent.Disconnected, (reason) => {
		document.querySelectorAll('[data-livekit-audio]').forEach((el) => el.remove());
		disconnectedCb(leaving ? 'left' : reason === lk.DisconnectReason.PARTICIPANT_REMOVED ? 'removed' : 'lost');
	});
	return {
		async connect(url, token) {
			await room.connect(url, token);
			applyBlocks();
			applyMutes();
			snapshot();
			audioCb(!room.canPlaybackAudio);
		},
		disconnect() {
			leaving = true;
			void room.disconnect();
		},
		async setMic(on) {
			await room.localParticipant.setMicrophoneEnabled(on);
			snapshot();
		},
		async setCamera(on) {
			// the side chosen with Flip is kept when the camera is turned on again
			await room.localParticipant.setCameraEnabled(on, { facingMode: facing });
			snapshot();
		},
		async switchCamera() {
			const track = room.localParticipant.getTrackPublication(lk.Track.Source.Camera)?.track as import('livekit-client').LocalVideoTrack | undefined;
			if (!track) throw new Error('No Camera Track found');
			const next = facing === 'user' ? 'environment' : 'user';
			await track.restartTrack({ facingMode: next });
			facing = next;
			snapshot();
			return next;
		},
		async cameraCount() {
			try {
				return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput').length;
			} catch {
				return 0;
			}
		},
		setLocallyMuted(ids) {
			muted = new Set(ids);
			applyMutes();
		},
		async setScreenShare(on) {
			// captureScreenAudio: true, as RoomGlobalManager.toggleScreenShare
			await room.localParticipant.setScreenShareEnabled(on, { audio: true });
			snapshot();
		},
		async sendChat(payload) {
			await room.localParticipant.publishData(new Uint8Array(payload), { reliable: true, topic: 'chat' });
		},
		attachVideo(identity, el) {
			const p = find(identity);
			const track = p ? bestVideo(p)?.track : undefined;
			if (!track) return () => {};
			track.attach(el);
			return () => void track.detach(el);
		},
		setBlocked(ids) {
			blocked = new Set(ids);
			applyBlocks();
			snapshot();
		},
		startAudio: () => room.startAudio(),
		onAudioBlocked: (cb) => (audioCb = cb),
		onParticipants: (cb) => (participantsCb = cb),
		onChat: (cb) => (chatCb = cb),
		onDisconnected: (cb) => (disconnectedCb = cb)
	};
}
