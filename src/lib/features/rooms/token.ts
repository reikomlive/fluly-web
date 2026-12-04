// fetchLiveKitToken (services/speak/livekit_token_client.dart). The token server takes the identity from the Firebase ID token (no token: 401) and, for a
// room with a password, checks it from the X-Room-Password header (URI-encoded, never in the URL). The unauthenticated `username` retry of the old server
// is gone: the new server always refuses it.
export const TOKEN_SERVER = 'https://linguaflowy.netlify.app/.netlify/functions';

export class RoomBlockedError extends Error {
	constructor() {
		super("You can't join this room.");
	}
}
export class RoomBannedError extends Error {
	constructor() {
		super('You are banned');
	}
}
export class WrongPasswordError extends Error {
	constructor() {
		super('Incorrect access code');
	}
}
export class TooManyAttemptsError extends Error {
	constructor() {
		super('Too many attempts');
	}
}

export async function fetchLiveKitToken(a: { roomId: string; idToken: string; password?: string; fetchImpl?: typeof fetch; base?: string; timeoutMs?: number }): Promise<string> {
	const headers: Record<string, string> = { Authorization: `Bearer ${a.idToken}` };
	if (a.password) headers['X-Room-Password'] = encodeURIComponent(a.password);
	let res: Response;
	try {
		res = await (a.fetchImpl ?? fetch)(`${a.base ?? TOKEN_SERVER}/getToken?${new URLSearchParams({ roomName: a.roomId })}`, { headers, signal: AbortSignal.timeout(a.timeoutMs ?? 10_000) });
	} catch (e) {
		throw new Error(e instanceof DOMException && e.name === 'TimeoutError' ? 'Connection timed out. Please check your internet.' : 'No Internet Connection');
	}
	if (res.status === 200) {
		const body = (await res.json().catch(() => null)) as { token?: unknown } | null;
		if (body && typeof body.token === 'string' && body.token) return body.token;
		throw new Error('Invalid response: Token missing from server');
	}
	const code = ((await res.json().catch(() => null)) as { code?: unknown } | null)?.code;
	if (res.status === 429 || code === 'too_many_attempts') throw new TooManyAttemptsError();
	if (res.status === 403) {
		if (code === 'wrong_password') throw new WrongPasswordError();
		if (code === 'banned') throw new RoomBannedError();
		throw new RoomBlockedError();
	}
	throw new Error(`Server Error (${res.status})`);
}

/** banFromLiveRoom: the server removes the person from the call. Rejects when the server refuses or cannot be reached. */
export async function banFromLiveRoom(a: { roomId: string; targetUid: string; idToken: string; fetchImpl?: typeof fetch; base?: string }): Promise<void> {
	const res = await (a.fetchImpl ?? fetch)(`${a.base ?? TOKEN_SERVER}/banUser`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${a.idToken}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ roomName: a.roomId, targetUid: a.targetUid }),
		signal: AbortSignal.timeout(10_000)
	});
	if (res.status !== 200) throw new Error(`Server Error (${res.status})`);
}

/** The call server is at capacity: Flutter's _handleJoinError checks the error text for "limit exceeded" or "connectexception" (any case). */
export function isLiveLimitError(e: unknown): boolean {
	const text = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).toLowerCase();
	return text.includes('limit exceeded') || text.includes('connectexception');
}
