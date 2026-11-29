// e2e only (see transport.ts). Tests drive it through window.__flulyLive: add people, speak, turn cameras on, send chat, remove me.
import type { LiveParticipant, RoomTransport } from './transport';

export function createFakeTransport(): RoomTransport {
	let participantsCb: (l: LiveParticipant[]) => void = () => {};
	let chatCb: (b: Uint8Array, s: string | undefined) => void = () => {};
	let disconnectedCb: (r: 'left' | 'removed' | 'lost') => void = () => {};
	let audioCb: (blocked: boolean) => void = () => {};
	let me: LiveParticipant | null = null;
	let blocked = new Set<string>();
	let facing: 'user' | 'environment' = 'user';
	let cameras = 2;
	const others = new Map<string, LiveParticipant>();
	const emit = () => participantsCb(me ? [me, ...[...others.values()].filter((p) => !blocked.has(p.identity))] : []);
	const log: Array<{ op: string; args?: unknown }> = [];
	const w = window as unknown as { __flulyLive?: unknown; __flulyLiveLog?: typeof log; __flulyLiveFail?: string };
	const video = (p: LiveParticipant) => (p.screenOn ? `screen-${p.identity}` : p.cameraOn ? `cam-${p.identity}` : null);
	w.__flulyLiveLog = log;
	w.__flulyLive = {
		join: (identity: string, name: string) => (others.set(identity, { identity, name, speaking: false, micOn: true, cameraOn: false, screenOn: false, local: false, video: null }), emit()),
		speak: (identity: string, on: boolean) => {
			const p = others.get(identity);
			if (p) p.speaking = on;
			emit();
		},
		camera: (identity: string, on: boolean) => {
			const p = others.get(identity);
			if (p) Object.assign(p, { cameraOn: on, video: null }, { video: video({ ...p, cameraOn: on }) });
			emit();
		},
		chat: (identity: string, payload: unknown) => chatCb(new TextEncoder().encode(JSON.stringify(payload)), identity),
		audioBlocked: (b: boolean) => audioCb(b),
		cameras: (n: number) => (cameras = n),
		remove: () => disconnectedCb('removed'),
		drop: () => disconnectedCb('lost')
	};
	return {
		async connect(url, token) {
			log.push({ op: 'connect', args: { url, token } });
			if (w.__flulyLiveFail) throw new Error(w.__flulyLiveFail);
			me = { identity: 'me', name: 'me', speaking: false, micOn: false, cameraOn: false, screenOn: false, local: true, video: null };
			emit();
		},
		disconnect() {
			log.push({ op: 'disconnect' });
			disconnectedCb('left');
		},
		async setMic(on) {
			log.push({ op: 'setMic', args: on });
			if (me) me.micOn = on;
			emit();
		},
		async setCamera(on) {
			log.push({ op: 'setCamera', args: on });
			if (me) Object.assign(me, { cameraOn: on }, { video: video({ ...me, cameraOn: on }) });
			emit();
		},
		async setScreenShare(on) {
			log.push({ op: 'setScreenShare', args: on });
			if (me) Object.assign(me, { screenOn: on }, { video: video({ ...me, screenOn: on }) });
			emit();
		},
		async switchCamera() {
			log.push({ op: 'switchCamera' });
			if (!me?.cameraOn) throw new Error('No Camera Track found');
			facing = facing === 'user' ? 'environment' : 'user';
			return facing;
		},
		async cameraCount() {
			return cameras;
		},
		setLocallyMuted(ids) {
			log.push({ op: 'setLocallyMuted', args: ids });
		},
		async sendChat(payload) {
			log.push({ op: 'sendChat', args: new TextDecoder().decode(payload) });
		},
		attachVideo(identity, el) {
			log.push({ op: 'attachVideo', args: identity });
			el.dataset.attached = identity;
			return () => delete el.dataset.attached;
		},
		setBlocked(ids) {
			log.push({ op: 'setBlocked', args: ids });
			blocked = new Set(ids);
			emit();
		},
		async startAudio() {
			log.push({ op: 'startAudio' });
			audioCb(false);
		},
		onAudioBlocked: (cb) => (audioCb = cb),
		onParticipants: (cb) => (participantsCb = cb),
		onChat: (cb) => (chatCb = cb),
		onDisconnected: (cb) => (disconnectedCb = cb)
	};
}
