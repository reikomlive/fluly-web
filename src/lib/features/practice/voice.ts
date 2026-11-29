// Voice notes (practice_voice_recorder.dart, hybrid_storage_service.dart). Flutter Web records WAV (24 kHz, mono); so does this, so every browser can play
// every note (MediaRecorder gives webm in Chrome and mp4 in Safari, which the other one cannot play). Upload: the Supabase Storage bucket `practice_audio`,
// file `<uid>_<microseconds>.wav`, upsert, public URL, exactly as HybridStorageService._uploadToSupabaseWithRetry (two attempts, 500 ms * attempt apart).
// The keys sent are the public gateway ones, the same as the web-tools client: nothing here is a secret.
import { PUBLIC_SUPABASE_GATEWAY_JWT, PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL } from '$env/static/public';

export const VOICE_BUCKET = 'practice_audio';
export const VOICE_RATE = 24000;
export const MAX_VOICE_SECONDS = 120;
export const MIN_VOICE_SECONDS = 1;

/** 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, rate = VOICE_RATE): Uint8Array {
	const out = new Uint8Array(44 + samples.length * 2);
	const v = new DataView(out.buffer);
	const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
	str(0, 'RIFF');
	v.setUint32(4, 36 + samples.length * 2, true);
	str(8, 'WAVE');
	str(12, 'fmt ');
	v.setUint32(16, 16, true);
	v.setUint16(20, 1, true);
	v.setUint16(22, 1, true);
	v.setUint32(24, rate, true);
	v.setUint32(28, rate * 2, true);
	v.setUint16(32, 2, true);
	v.setUint16(34, 16, true);
	str(36, 'data');
	v.setUint32(40, samples.length * 2, true);
	for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
	return out;
}

/** Mixes channels to mono and resamples linearly. */
export function toMonoRate(channels: Float32Array[], fromRate: number, toRate = VOICE_RATE): Float32Array {
	const n = channels[0]?.length ?? 0;
	const mono = new Float32Array(n);
	for (const c of channels) for (let i = 0; i < n; i++) mono[i] += c[i] / channels.length;
	if (fromRate === toRate) return mono;
	const len = Math.floor((n * toRate) / fromRate);
	const out = new Float32Array(len);
	for (let i = 0; i < len; i++) {
		const pos = (i * fromRate) / toRate;
		const a = Math.floor(pos);
		const b = Math.min(n - 1, a + 1);
		out[i] = mono[a] + (mono[b] - mono[a]) * (pos - a);
	}
	return out;
}

export const voiceFileName = (uid: string, microseconds: number): string => `${uid}_${microseconds}.wav`;
export const publicVoiceUrl = (fileName: string, base = PUBLIC_SUPABASE_URL): string => `${base}/storage/v1/object/public/${VOICE_BUCKET}/${fileName}`;

export interface UploadResult {
	url: string;
	provider: 'supabase';
}

export async function uploadVoiceNote(wav: Uint8Array, uid: string, o: { fetchFn?: typeof fetch; now?: () => number; sleep?: (ms: number) => Promise<void>; base?: string } = {}): Promise<UploadResult | null> {
	const f = o.fetchFn ?? fetch;
	const base = o.base ?? PUBLIC_SUPABASE_URL;
	const name = voiceFileName(uid, Math.round((o.now ?? (() => Date.now()))() * 1000));
	for (let attempt = 1; attempt <= 2; attempt++) {
		try {
			const res = await f(`${base}/storage/v1/object/${VOICE_BUCKET}/${name}`, {
				method: 'POST',
				headers: { apikey: PUBLIC_SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${PUBLIC_SUPABASE_GATEWAY_JWT}`, 'Content-Type': 'audio/wav', 'x-upsert': 'true', 'cache-control': 'max-age=3600' },
				body: wav as BodyInit
			});
			if (res.ok) return { url: publicVoiceUrl(name, base), provider: 'supabase' };
		} catch {
			// retried below
		}
		if (attempt < 2) await (o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(500 * attempt);
	}
	return null;
}

/** Microphone recording. `stop()` resolves with the WAV, or null when it is shorter than a second. */
export class VoiceRecorder {
	private rec: MediaRecorder | null = null;
	private chunks: Blob[] = [];
	private stream: MediaStream | null = null;
	private started = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;
	onAutoStop: (() => void) | null = null;

	async start(): Promise<boolean> {
		try {
			this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch {
			return false;
		}
		this.chunks = [];
		this.rec = new MediaRecorder(this.stream);
		this.rec.ondataavailable = (e) => e.data.size > 0 && this.chunks.push(e.data);
		this.rec.start();
		this.started = Date.now();
		this.timer = setTimeout(() => this.onAutoStop?.(), MAX_VOICE_SECONDS * 1000);
		return true;
	}
	async stop(): Promise<Uint8Array | null> {
		const rec = this.rec;
		if (!rec) return null;
		if (this.timer) clearTimeout(this.timer);
		const seconds = (Date.now() - this.started) / 1000;
		await new Promise<void>((done) => {
			rec.onstop = () => done();
			rec.stop();
		});
		this.stream?.getTracks().forEach((t) => t.stop());
		this.rec = null;
		if (seconds < MIN_VOICE_SECONDS) return null;
		const ctx = new AudioContext();
		try {
			const audio = await ctx.decodeAudioData(await new Blob(this.chunks).arrayBuffer());
			const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
			return encodeWav(toMonoRate(channels, audio.sampleRate));
		} finally {
			void ctx.close();
		}
	}
	cancel(): void {
		if (this.timer) clearTimeout(this.timer);
		try {
			this.rec?.stop();
		} catch {
			// not recording
		}
		this.stream?.getTracks().forEach((t) => t.stop());
		this.rec = null;
	}
}
