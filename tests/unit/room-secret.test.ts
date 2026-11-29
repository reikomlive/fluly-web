import { describe, expect, it } from 'vitest';
import { buildRoomSecret, pbkdf2Sha256 } from '../../src/lib/domain/room-secret';

const salt = Uint8Array.from({ length: 16 }, (_, i) => i);
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');

// The vectors of the security branch (packages/shared_ui/test/livekit_token_client_test.dart, "PBKDF2 matches the token server (Node crypto) vectors"):
// Dart and Node agree on them, and so must the browser.
describe('room secret = the Dart and Node implementations', () => {
	it('1000 iterations, a non-ASCII password', async () => {
		expect(b64(await pbkdf2Sha256('pässwörd 1234', salt, 1000, 32))).toBe('5SsyjW3zs3Y6x1b1lpfBmf0p1tbD2xdzc0t1kAqaZt4=');
	});
	it('100000 iterations, "1234"', async () => {
		expect(b64(await pbkdf2Sha256('1234', salt, 100000, 32))).toBe('hp5sg1DFvrCsw5n7qsO2DSIEM4lrJqZHc00NjxWG4fo=');
	});
	it('the document has exactly the fields the rules accept', async () => {
		const s = await buildRoomSecret('1234', salt);
		expect(s).toEqual({ v: 1, alg: 'pbkdf2-sha256', iterations: 100000, keyLength: 32, salt: b64(salt), hash: 'hp5sg1DFvrCsw5n7qsO2DSIEM4lrJqZHc00NjxWG4fo=' });
		const random = await buildRoomSecret('1234');
		expect(Buffer.from(random.salt as string, 'base64')).toHaveLength(16);
		expect(random.salt).not.toBe((await buildRoomSecret('1234')).salt);
	});
});
