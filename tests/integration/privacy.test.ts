import { describe, expect, it } from 'vitest';
import { buildRoomSecret } from '../../src/lib/domain/room-secret';
import { newRoomDoc } from '../../src/lib/domain/rooms';
import { AUTH, PASSWORD, PATCHED, REST, adminGet, adminSet, backend, denied, idTokenOf, signedInUser, waitForSession } from './helpers';

type U = { uid: string; email: string };
async function as(u: U): Promise<void> {
	expect(await (await backend()).signInWithEmail(u.email, PASSWORD)).toBe('ok');
	await waitForSession(u.uid);
}
const call = (path: string, token: string | null, init: RequestInit = {}) => fetch(`${REST}/${path}`, { ...init, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' } });

// These rules were added after the saved pre-patch file: current rules only.
describe.runIf(PATCHED)('room password secret against the real rules', () => {
	it('the host creates the room and its secret in one batch; nobody can read the secret; others cannot write it; deleting the room deletes it', async () => {
		const b = await backend();
		const host = await signedInUser('pv-host', 'Host');
		const other = await signedInUser('pv-other', 'Other');
		await as(host);
		const doc = newRoomDoc({ id: 'pv-r1', hostId: host.uid, hostName: 'Host', hostAvatarUrl: null, xp: 0, title: 'T', description: '', language: 'French', level: 'A1', maxMembers: 4, password: '1234' });
		expect(doc.hasPassword).toBe(true);
		expect(doc).not.toHaveProperty('password');
		await b.createRoom('pv-r1', doc as never, await buildRoomSecret('1234'));
		const secret = await adminGet('rooms/pv-r1/private/secret');
		expect(secret).toMatchObject({ v: 1, alg: 'pbkdf2-sha256', iterations: 100000, keyLength: 32 });
		expect(await adminGet('rooms/pv-r1')).toMatchObject({ hasPassword: true });
		expect(await adminGet('rooms/pv-r1')).not.toHaveProperty('password');
		// nobody reads it, not even the host
		const hostToken = await idTokenOf(host.email);
		expect((await call('rooms/pv-r1/private/secret', hostToken)).status).toBe(403);
		expect((await call('rooms/pv-r1/private/secret', await idTokenOf(other.email))).status).toBe(403);
		expect((await call('rooms/pv-r1/private/secret', null)).status).toBe(403);
		// another person cannot replace it; extra fields and weak parameters are refused even for the host
		const put = (token: string, fields: Record<string, unknown>) => call('rooms/pv-r1/private/secret', token, { method: 'PATCH', body: JSON.stringify({ fields }) });
		const good = { v: { integerValue: '1' }, alg: { stringValue: 'pbkdf2-sha256' }, iterations: { integerValue: '100000' }, keyLength: { integerValue: '32' }, salt: { stringValue: secret!.salt as string }, hash: { stringValue: secret!.hash as string } };
		expect((await put(await idTokenOf(other.email), good)).status).toBe(403);
		expect((await put(hostToken, { ...good, extra: { stringValue: 'x' } })).status).toBe(403);
		expect((await put(hostToken, { ...good, iterations: { integerValue: '5' } })).status).toBe(403);
		expect((await put(hostToken, good)).status).toBe(200);
		// a room without a password has no secret and the batch still works
		await b.createRoom('pv-r2', newRoomDoc({ id: 'pv-r2', hostId: host.uid, hostName: 'Host', hostAvatarUrl: null, xp: 0, title: 'T', description: '', language: 'French', level: 'A1', maxMembers: 4, password: '' }) as never);
		expect(await adminGet('rooms/pv-r2/private/secret')).toBeNull();
		// someone who is not the host cannot create a secret for another person's room
		await as(other);
		expect(await denied(b.createRoom('pv-r3', { ...doc, id: 'pv-r3', hostId: host.uid } as never, await buildRoomSecret('1234')))).toBe('permission-denied');
		// deleting the room deletes the secret in the same batch; a non-host cannot
		expect(await denied(b.deleteRoom('pv-r1'))).toBe('permission-denied');
		expect(await adminGet('rooms/pv-r1/private/secret')).not.toBeNull();
		await as(host);
		await b.deleteRoom('pv-r1');
		expect(await adminGet('rooms/pv-r1')).toBeNull();
		expect(await adminGet('rooms/pv-r1/private/secret')).toBeNull();
	});
});

describe.runIf(PATCHED)('profile privacy against the real rules', () => {
	it('sign-up writes the email only to users/{uid}/private/profile; the profile edit moves city and birth date there and a location also writes coarseLocation', async () => {
		const b = await backend();
		const me = await signedInUser('pv-me', 'Me');
		const pub = await adminGet(`users/${me.uid}`);
		expect(pub).not.toHaveProperty('email');
		expect(pub).not.toHaveProperty('birthDate');
		expect(pub).not.toHaveProperty('location');
		expect(await adminGet(`users/${me.uid}/private/profile`)).toMatchObject({ email: me.email });
		await b.updateProfile(me.uid, { bio: 'hello', city: 'Paris', birthDate: { $timestamp: '2000-05-01T00:00:00.000Z' }, location: { lat: 48.8566, lng: 2.3522 } as never });
		const after = await adminGet(`users/${me.uid}`);
		expect(after).toMatchObject({ bio: 'hello' });
		for (const k of ['city', 'birthDate', 'location', 'email']) expect(after).not.toHaveProperty(k);
		expect(after?.coarseLocation).toMatchObject({ latitude: 48.8, longitude: 2.4 });
		const priv = await adminGet(`users/${me.uid}/private/profile`);
		expect(priv).toMatchObject({ email: me.email, city: 'Paris' });
		expect(priv?.location).toMatchObject({ latitude: 48.8566, longitude: 2.3522 });
		// the own profile reads the private values first
		const p = await b.getProfile(me.uid);
		expect(p?.email).toBe(me.email);
		expect(p?.birthDate).toBe('2000-05-01T00:00:00.000Z');
		expect((p?.doc as Record<string, unknown>).city).toBe('Paris');
	});

	it('the private profile is readable and writable by its owner and the admin only; the fallback to legacy public fields still works', async () => {
		const me = await signedInUser('pv-a', 'A');
		const other = await signedInUser('pv-b', 'B');
		const t = await idTokenOf(other.email);
		expect((await call(`users/${me.uid}/private/profile`, t)).status).toBe(403);
		expect((await call(`users/${me.uid}/private/profile`, t, { method: 'PATCH', body: JSON.stringify({ fields: { email: { stringValue: 'x@y.z' } } }) })).status).toBe(403);
		expect((await call(`users/${me.uid}/private/profile`, await idTokenOf(me.email))).status).toBe(200);
		const admin = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'reikomuk@gmail.com', password: PASSWORD, returnSecureToken: true }) }).then((r) => r.json() as Promise<{ idToken?: string }>);
		const adminToken = admin.idToken ?? (await idTokenOf('reikomuk@gmail.com'));
		expect((await call(`users/${me.uid}/private/profile`, adminToken)).status).toBe(200);
		// a legacy account (email still in the public document, no private profile): the own profile falls back to it
		const b = await backend();
		await as(me);
		await adminSet(`users/${me.uid}`, { displayName: 'A', email: 'legacy@example.com', nativeLanguage: 'en' });
		await adminSet(`users/${me.uid}/private/profile`, {});
		const p = await b.getProfile(me.uid);
		expect(p?.email).toBe('legacy@example.com');
	});
});

describe.runIf(PATCHED)('admin user search by email over the private profiles', () => {
	const group = (token: string, q: string) =>
		fetch(`${REST.replace(/\/documents$/, '')}/documents:runQuery`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
			body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'private', allDescendants: true }], where: { compositeFilter: { op: 'AND', filters: [{ fieldFilter: { field: { fieldPath: 'email' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: q } } }, { fieldFilter: { field: { fieldPath: 'email' }, op: 'LESS_THAN', value: { stringValue: `${q}` } } }] } }, limit: 10 } })
		});

	// The admin email search rule is deployed (monorepo firestore.rules), so this runs against the real rules file.
	it('the admin finds a user by email and nobody else can', async () => {
		const me = await signedInUser('pv-s', 'S');
		const other = await signedInUser('pv-t', 'T');
		const admin = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'reikomuk@gmail.com', password: PASSWORD, returnSecureToken: true }) }).then((r) => r.json() as Promise<{ idToken?: string }>);
		const adminToken = admin.idToken ?? (await idTokenOf('reikomuk@gmail.com'));
		const q = me.email.slice(0, me.email.indexOf('@'));
		const res = await group(adminToken, q);
		expect(res.status).toBe(200);
		const rows = ((await res.json()) as Array<{ document?: { name: string } }>).filter((r) => r.document).map((r) => r.document!.name);
		expect(rows.some((n) => n.includes(`/users/${me.uid}/private/profile`))).toBe(true);
		expect((await group(await idTokenOf(other.email), q)).status).toBe(403);
		// the room secrets stay unreadable for everybody, the admin included
		expect((await call('rooms/pv-r2/private/secret', adminToken)).status).toBe(403);
	});
});
