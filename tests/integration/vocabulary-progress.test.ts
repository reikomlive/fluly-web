import { describe, expect, it } from 'vitest';
import { AUTH, PASSWORD, PATCHED, REST, adminSet, bareUser, idTokenOf } from './helpers';

const call = (path: string, token: string | null, init: RequestInit = {}) => fetch(`${REST}/${path}`, { ...init, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' } });
/** structuredQuery on `vocabulary` (word duel's `fetchWordsForSession` asks where userId == me and language == code, limit). */
const query = (token: string, where: Array<[string, string]>) =>
	fetch(`${REST.replace(/\/documents$/, '')}/documents:runQuery`, {
		method: 'POST',
		headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
		body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'vocabulary' }], where: { compositeFilter: { op: 'AND', filters: where.map(([f, v]) => ({ fieldFilter: { field: { fieldPath: f }, op: 'EQUAL', value: { stringValue: v } } })) } }, limit: 20 } })
	});
const fields = (o: Record<string, string>) => JSON.stringify({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { stringValue: v }])) });

// These rules were added after the saved pre-patch file, so they are checked with the current rules only.
describe.runIf(PATCHED)('top-level /vocabulary: own documents only', () => {
	it('word duel\'s exact query works, an unfiltered or somebody else\'s query and get do not', async () => {
		const me = await bareUser('vc-a');
		const other = await bareUser('vc-b');
		await adminSet('vocabulary/vc-mine', { userId: me.uid, word: 'maison', language: 'fr', translation: 'house' });
		await adminSet('vocabulary/vc-theirs', { userId: other.uid, word: 'chat', language: 'fr', translation: 'cat' });
		const token = await idTokenOf(me.email);
		const ok = await query(token, [['userId', me.uid], ['language', 'fr']]);
		expect(ok.status).toBe(200);
		const rows = ((await ok.json()) as Array<{ document?: { name: string } }>).filter((r) => r.document).map((r) => r.document!.name.split('/').pop());
		expect(rows).toEqual(['vc-mine']);
		expect((await query(token, [['language', 'fr']])).status).toBe(403); // not filtered by my uid: refused
		expect((await query(token, [['userId', other.uid]])).status).toBe(403);
		expect((await call('vocabulary/vc-mine', token)).status).toBe(200);
		expect((await call('vocabulary/vc-theirs', token)).status).toBe(403);
		expect((await call('vocabulary/vc-mine', null)).status).toBe(403);
	});
	it('create, update and delete need userId == me (and an update may not hand a word to someone else)', async () => {
		const me = await bareUser('vc-c');
		const other = await bareUser('vc-d');
		const token = await idTokenOf(me.email);
		expect((await call('vocabulary/vc-new', token, { method: 'PATCH', body: fields({ userId: me.uid, word: 'a' }) })).status).toBe(200);
		expect((await call('vocabulary/vc-forged', token, { method: 'PATCH', body: fields({ userId: other.uid, word: 'a' }) })).status).toBe(403);
		expect((await call('vocabulary/vc-new?updateMask.fieldPaths=userId', token, { method: 'PATCH', body: fields({ userId: other.uid }) })).status).toBe(403);
		const otherToken = await idTokenOf(other.email);
		expect((await call('vocabulary/vc-new', otherToken, { method: 'DELETE' })).status).toBe(403);
		expect((await call('vocabulary/vc-new', token, { method: 'DELETE' })).status).toBe(200);
	});
});

describe.runIf(PATCHED)('/progress is admin only', () => {
	it('a signed-in user can neither read nor write; the admin email can', async () => {
		const me = await bareUser('pg-a');
		await adminSet('progress/pg-doc', { userId: me.uid, note: 'x' });
		const token = await idTokenOf(me.email);
		expect((await call('progress/pg-doc', token)).status).toBe(403);
		expect((await call('progress/pg-doc', token, { method: 'PATCH', body: fields({ note: 'y' }) })).status).toBe(403);
		expect((await call('progress/pg-doc', null)).status).toBe(403);
		// the admin account (the rules compare the token email)
		const admin = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'reikomuk@gmail.com', password: PASSWORD, returnSecureToken: true }) }).then((r) => r.json() as Promise<{ idToken?: string }>);
		const adminToken = admin.idToken ?? (await idTokenOf('reikomuk@gmail.com'));
		expect((await call('progress/pg-doc', adminToken)).status).toBe(200);
		expect((await call('progress/pg-doc', adminToken, { method: 'PATCH', body: fields({ note: 'z' }) })).status).toBe(200);
	});
});
