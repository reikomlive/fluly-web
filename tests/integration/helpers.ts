import { expect } from 'vitest';
import type { Backend } from '../../src/lib/firebase/backend';
import { decodeFields } from '../../src/lib/firebase/firestore-rest';

export const FS = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
export const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099';
export const REST = `http://${FS}/v1/projects/demo-fluly/databases/(default)/documents`;
const OWNER = { Authorization: 'Bearer owner' }; // the emulator treats this token as an admin that bypasses the rules
/** True with the rules as they are now (they contain backend-patches/firestore-rules-social.patch); false with `--rules=pre-patch`. */
export const PATCHED = process.env.RULES_MODE !== 'pre-patch';
export const PASSWORD = 'secret123';

let cached: Promise<Backend> | null = null;
export const backend = (): Promise<Backend> => (cached ??= import('../../src/lib/firebase/real-backend').then((m) => m.createRealBackend()));

// ---- admin access to Firestore (bypasses rules) ----
type Json = string | number | boolean | null | Date | Json[] | { [k: string]: Json };
function enc(v: Json): Record<string, unknown> {
	if (v === null) return { nullValue: null };
	if (typeof v === 'string') return { stringValue: v };
	if (typeof v === 'boolean') return { booleanValue: v };
	if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
	if (v instanceof Date) return { timestampValue: v.toISOString() };
	if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
	if ('$geo' in v) return { geoPointValue: { latitude: (v as any).$geo.lat, longitude: (v as any).$geo.lng } };
	return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
}
export async function adminSet(path: string, data: Record<string, Json>): Promise<void> {
	const res = await fetch(`${REST}/${path}`, { method: 'PATCH', headers: { ...OWNER, 'content-type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, x]) => [k, enc(x)])) }) });
	if (!res.ok) throw new Error(`adminSet ${path}: ${res.status} ${await res.text()}`);
}
export async function adminGet(path: string): Promise<Record<string, unknown> | null> {
	const res = await fetch(`${REST}/${path}`, { headers: OWNER });
	if (res.status === 404) return null;
	if (!res.ok) throw new Error(`adminGet ${path}: ${res.status}`);
	return decodeFields(((await res.json()) as { fields?: never }).fields ?? {});
}
export async function adminList(collection: string): Promise<string[]> {
	const res = await fetch(`${REST}/${collection}?pageSize=300`, { headers: OWNER });
	const body = (await res.json()) as { documents?: Array<{ name: string }> };
	return (body.documents ?? []).map((d) => d.name.split('/').pop() as string).sort();
}

// ---- auth ----
let counter = 0;
export const uniqueEmail = (tag: string) => `${tag}-${Date.now()}-${++counter}@example.com`;
const idt = (path: string, body: unknown, headers: Record<string, string> = {}) =>
	fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/${path}?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }).then((r) => r.json() as Promise<Record<string, any>>);

/** The emulator's own way to mark an email as verified (what clicking the link does). */
export async function verifyEmail(email: string): Promise<string> {
	const s = await idt('accounts:signInWithPassword', { email, password: PASSWORD, returnSecureToken: true });
	await idt('accounts:update', { localId: s.localId, emailVerified: true }, OWNER);
	return s.localId as string;
}

/** Registers through the real backend (account plus users/{uid}), verifies the email and signs in. Returns the uid. */
export async function signedInUser(tag: string, name = 'Test User'): Promise<{ uid: string; email: string }> {
	const b = await backend();
	const email = uniqueEmail(tag);
	expect(await b.registerWithEmail(email, PASSWORD, name)).toBe('ok');
	const uid = await verifyEmail(email);
	expect(await b.signInWithEmail(email, PASSWORD)).toBe('ok');
	await waitForSession(uid);
	return { uid, email };
}

export function waitForSession(uid: string | null): Promise<void> {
	return backend().then(
		(b) =>
			new Promise<void>((resolve) => {
				const stop = b.onSession((u) => {
					if ((u?.uid ?? null) === uid) {
						queueMicrotask(() => stop());
						resolve();
					}
				});
			})
	);
}

/** An account created straight in the Auth emulator (no users/{uid} document), signed in through the real backend. */
export async function bareUser(tag: string): Promise<{ uid: string; email: string }> {
	const email = uniqueEmail(tag);
	const s = await idt('accounts:signUp', { email, password: PASSWORD, returnSecureToken: true });
	await idt('accounts:update', { localId: s.localId, emailVerified: true }, OWNER);
	const b = await backend();
	expect(await b.signInWithEmail(email, PASSWORD)).toBe('ok');
	await waitForSession(s.localId);
	return { uid: s.localId as string, email };
}

/** Rejection helper: the real backend surfaces Firestore's error code. */
export async function denied(p: Promise<unknown>): Promise<string> {
	try {
		await p;
	} catch (e) {
		return (e as { code?: string }).code ?? String(e);
	}
	return 'allowed';
}

/** An ID token for an existing emulator account, for raw REST calls that must be judged by the rules as that user. */
export async function idTokenOf(email: string): Promise<string> {
	return (await idt('accounts:signInWithPassword', { email, password: PASSWORD, returnSecureToken: true })).idToken as string;
}

/** PATCH a document over REST as a user (rules apply). Returns the response so a test can read the status. */
export function restWrite(path: string, data: Record<string, Json>, idToken: string | null): Promise<Response> {
	return fetch(`${REST}/${path}`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json', ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
		body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, x]) => [k, enc(x)])) })
	});
}
