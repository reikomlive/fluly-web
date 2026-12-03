import { describe, expect, it } from 'vitest';
import { VOICE_BUCKET, encodeWav, publicVoiceUrl, signedVoiceUpload, toMonoRate, uploadVoiceNote, voiceFileName } from '../../src/lib/features/practice/voice';

describe('voice notes', () => {
	it('a WAV header: 24 kHz, mono, 16 bit; samples clipped', () => {
		const w = encodeWav(Float32Array.from([0, 1, -1, 2]), 24000);
		const v = new DataView(w.buffer);
		expect(String.fromCharCode(...w.slice(0, 4))).toBe('RIFF');
		expect(String.fromCharCode(...w.slice(8, 12))).toBe('WAVE');
		expect([v.getUint16(20, true), v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true)]).toEqual([1, 1, 24000, 16]);
		expect(v.getUint32(40, true)).toBe(8);
		expect([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true), v.getInt16(50, true)]).toEqual([0, 32767, -32767, 32767]);
	});
	it('mono mix and resampling', () => {
		const out = toMonoRate([Float32Array.from([1, 1, 1, 1]), Float32Array.from([0, 0, 0, 0])], 48000, 24000);
		expect(out).toHaveLength(2);
		expect(out[0]).toBeCloseTo(0.5);
	});
	it('file name and public URL like Flutter', () => {
		expect(voiceFileName('u1', 1234567)).toBe('u1_1234567.wav');
		expect(publicVoiceUrl('u1_1.wav', 'https://x.supabase.co')).toBe(`https://x.supabase.co/storage/v1/object/public/${VOICE_BUCKET}/u1_1.wav`);
	});
	it('uploads through a signed URL from practice-upload, with the Firebase token, never upserting', async () => {
		const calls: Array<{ url: string; method?: string; headers: Record<string, string>; body?: unknown }> = [];
		const f = (async (u: string, i?: RequestInit) => {
			calls.push({ url: u, method: i?.method, headers: i?.headers as Record<string, string>, body: i?.body });
			if (u.endsWith('/functions/v1/practice-upload'))
				return Response.json({ path: 'u1/5.wav', signedUrl: 'https://x.supabase.co/storage/v1/object/upload/sign/practice_audio/u1/5.wav?token=t', publicUrl: 'https://x.supabase.co/storage/v1/object/public/practice_audio/u1/5.wav' });
			return new Response('{}');
		}) as unknown as typeof fetch;
		const r = await uploadVoiceNote(new Uint8Array(4), 'u1', { fetchFn: f, base: 'https://x.supabase.co', getToken: async () => 'idtok' });
		expect(r).toEqual({ url: 'https://x.supabase.co/storage/v1/object/public/practice_audio/u1/5.wav', provider: 'supabase' });
		expect(calls).toHaveLength(2);
		expect(calls[0].headers).toMatchObject({ 'X-Fluly-Firebase-Authorization': 'Bearer idtok' });
		expect(JSON.parse(String(calls[0].body))).toEqual({ extension: 'wav' });
		expect(calls[1]).toMatchObject({ url: 'https://x.supabase.co/storage/v1/object/upload/sign/practice_audio/u1/5.wav?token=t', method: 'PUT' });
		expect(calls[1].headers).toMatchObject({ 'Content-Type': 'audio/wav', 'x-upsert': 'false' });
	});
	it('the signed route is skipped when signed out or when the function fails', async () => {
		const f = (async () => new Response('no', { status: 503 })) as unknown as typeof fetch;
		expect(await signedVoiceUpload(new Uint8Array(1), { fetchFn: f, getToken: async () => null })).toBeNull();
		expect(await signedVoiceUpload(new Uint8Array(1), { fetchFn: f, getToken: async () => 'idtok' })).toBeNull();
	});
	it('falls back to the old direct upload: once, upsert, to the practice_audio bucket; retries once; gives up after two', async () => {
		const calls: Array<{ url: string; headers: Record<string, string> }> = [];
		const ok = (async (u: string, i?: RequestInit) => (calls.push({ url: u, headers: i?.headers as Record<string, string> }), new Response('{}', { status: 200 }))) as unknown as typeof fetch;
		const r = await uploadVoiceNote(new Uint8Array(4), 'u1', { fetchFn: ok, now: () => 1000, base: 'https://x.supabase.co', sleep: async () => {}, getToken: async () => null });
		expect(r).toEqual({ url: 'https://x.supabase.co/storage/v1/object/public/practice_audio/u1_1000000.wav', provider: 'supabase' });
		expect(calls[0].url).toBe('https://x.supabase.co/storage/v1/object/practice_audio/u1_1000000.wav');
		expect(calls[0].headers).toMatchObject({ 'Content-Type': 'audio/wav', 'x-upsert': 'true' });
		let n = 0;
		const flaky = (async () => (++n === 1 ? new Response('no', { status: 500 }) : new Response('{}'))) as unknown as typeof fetch;
		expect(await uploadVoiceNote(new Uint8Array(1), 'u1', { fetchFn: flaky, sleep: async () => {}, getToken: async () => null })).not.toBeNull();
		expect(n).toBe(2);
		n = 0;
		const bad = (async () => (n++, new Response('no', { status: 403 }))) as unknown as typeof fetch;
		expect(await uploadVoiceNote(new Uint8Array(1), 'u1', { fetchFn: bad, sleep: async () => {}, getToken: async () => null })).toBeNull();
		expect(n).toBe(2);
	});
});
