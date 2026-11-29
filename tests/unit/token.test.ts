import { describe, expect, it } from 'vitest';
import { RoomBannedError, RoomBlockedError, TooManyAttemptsError, WrongPasswordError, fetchLiveKitToken } from '../../src/lib/features/rooms/token';

const reply = (status: number, body: unknown): typeof fetch => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
const calls: Array<{ url: string; headers: Record<string, string> }> = [];
const spy = (inner: typeof fetch): typeof fetch => (async (url: string, init?: RequestInit) => {
	calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
	return inner(url, init);
}) as typeof fetch;

describe('getToken', () => {
	it('sends the Bearer token and the code in a header (URI-encoded), never in the URL', async () => {
		calls.length = 0;
		const token = await fetchLiveKitToken({ roomId: 'abc23', idToken: 'ID', password: 'pässwörd 12&3', fetchImpl: spy(reply(200, { token: 'jwt' })) });
		expect(token).toBe('jwt');
		expect(calls[0].url).toBe('https://linguaflowy.netlify.app/.netlify/functions/getToken?roomName=abc23');
		expect(calls[0].headers).toEqual({ Authorization: 'Bearer ID', 'X-Room-Password': encodeURIComponent('pässwörd 12&3') });
		expect(calls[0].url).not.toContain('username');
	});
	it('no code, no header', async () => {
		calls.length = 0;
		await fetchLiveKitToken({ roomId: 'r', idToken: 'ID', fetchImpl: spy(reply(200, { token: 'jwt' })) });
		expect(Object.keys(calls[0].headers)).toEqual(['Authorization']);
	});
	it('maps the server answers', async () => {
		const go = (status: number, body: unknown) => fetchLiveKitToken({ roomId: 'r', idToken: 'ID', fetchImpl: reply(status, body) });
		await expect(go(403, { code: 'wrong_password' })).rejects.toBeInstanceOf(WrongPasswordError);
		await expect(go(429, { code: 'too_many_attempts' })).rejects.toBeInstanceOf(TooManyAttemptsError);
		await expect(go(403, { code: 'banned' })).rejects.toBeInstanceOf(RoomBannedError);
		await expect(go(403, { code: 'blocked' })).rejects.toBeInstanceOf(RoomBlockedError);
		await expect(go(401, { code: 'unauthenticated' })).rejects.toThrow('Server Error (401)');
	});
	it('a network failure is not retried without the header', async () => {
		let n = 0;
		const failing = (async () => {
			n++;
			throw new TypeError('Failed to fetch');
		}) as unknown as typeof fetch;
		await expect(fetchLiveKitToken({ roomId: 'r', idToken: 'ID', fetchImpl: failing })).rejects.toThrow('No Internet Connection');
		expect(n).toBe(1);
	});
});
