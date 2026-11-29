// Room passwords (docs/security-fixes-2026-11.md in the monorepo). The password is never stored: `rooms/{id}/private/secret` holds a salted
// PBKDF2-HMAC-SHA256 hash that only the token server can read. This builds that document with WebCrypto, with the parameters the rules require.
export const SECRET_ITERATIONS = 100_000;
export const SECRET_KEY_LENGTH = 32;

const b64 = (bytes: Uint8Array): string => {
	let s = '';
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s);
};

/** PBKDF2-HMAC-SHA256 of the UTF-8 password. */
export async function pbkdf2Sha256(password: string, salt: Uint8Array, iterations: number, keyLength: number): Promise<Uint8Array> {
	const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
	return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, keyLength * 8));
}

/** The secret document: no other fields (the rules refuse extras). `salt` is injected for tests. */
export async function buildRoomSecret(password: string, salt: Uint8Array = crypto.getRandomValues(new Uint8Array(16)), iterations = SECRET_ITERATIONS): Promise<Record<string, unknown>> {
	const hash = await pbkdf2Sha256(password, salt, iterations, SECRET_KEY_LENGTH);
	return { v: 1, alg: 'pbkdf2-sha256', iterations, keyLength: SECRET_KEY_LENGTH, salt: b64(salt), hash: b64(hash) };
}
