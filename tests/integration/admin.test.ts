import { describe, expect, it } from 'vitest';
import { AUTH, PASSWORD, REST, adminSet, bareUser, idTokenOf } from './helpers';

const call = (path: string, token: string, init: RequestInit = {}) => fetch(`${REST}/${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
async function adminToken(): Promise<string> {
	const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'reikomuk@gmail.com', password: PASSWORD, returnSecureToken: true }) }).then((x) => x.json() as Promise<{ idToken?: string }>);
	return r.idToken ?? idTokenOf('reikomuk@gmail.com');
}

describe('admin data through the rules', () => {
	it('reports, bug reports and user bans: admin only; anyone signed in may create a report or a bug', async () => {
		const me = await bareUser('adm-a');
		await adminSet('reports/ad-r1', { targetId: 't', reporterId: 'x', type: 'user', status: 'pending', reason: 'r' });
		await adminSet('bug_reports/ad-b1', { title: 'b', status: 'open' });
		await adminSet('users/ad-target', { displayName: 'T', isBanned: false });
		const user = await idTokenOf(me.email);
		expect((await call('reports/ad-r1', user)).status).toBe(403);
		expect((await call('bug_reports/ad-b1', user)).status).toBe(403);
		expect((await call('bug_reports/ad-b1?updateMask.fieldPaths=status', user, { method: 'PATCH', body: JSON.stringify({ fields: { status: { stringValue: 'resolved' } } }) })).status).toBe(403);
		expect((await call('users/ad-target?updateMask.fieldPaths=isBanned', user, { method: 'PATCH', body: JSON.stringify({ fields: { isBanned: { booleanValue: true } } }) })).status).toBe(403);
		// with my own reporterId, as every app writer sends it (firestore-rules-rooms.patch refuses a report without it or in another name)
		expect((await call('reports?documentId=ad-new', user, { method: 'POST', body: JSON.stringify({ fields: { type: { stringValue: 'user' }, status: { stringValue: 'pending' }, reporterId: { stringValue: me.uid } } }) })).status).toBe(200);
		const admin = await adminToken();
		expect((await call('reports/ad-r1', admin)).status).toBe(200);
		expect((await call('bug_reports/ad-b1?updateMask.fieldPaths=status', admin, { method: 'PATCH', body: JSON.stringify({ fields: { status: { stringValue: 'resolved' } } }) })).status).toBe(200);
		expect((await call('users/ad-target?updateMask.fieldPaths=isBanned', admin, { method: 'PATCH', body: JSON.stringify({ fields: { isBanned: { booleanValue: true } } }) })).status).toBe(200);
	});
});

describe('admin leaderboard tab through the rules', () => {
	const patchXp = (id: string, xp: number, token: string) => call(`users/${id}?updateMask.fieldPaths=xp`, token, { method: 'PATCH', body: JSON.stringify({ fields: { xp: { integerValue: String(xp) } } }) });

	it('everybody may read the users ordered by XP; only the admin may set somebody\'s XP', async () => {
		const me = await bareUser('adm-lb');
		await adminSet('users/lb-top', { displayName: 'Top', xp: 900000 });
		await adminSet('users/lb-mid', { displayName: 'Mid', xp: 899999 });
		const user = await idTokenOf(me.email);
		const admin = await adminToken();
		const query = (token: string) =>
			fetch(`${REST.replace(/\/documents$/, '')}/documents:runQuery`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'users' }], orderBy: [{ field: { fieldPath: 'xp' }, direction: 'DESCENDING' }], limit: 2 } }) }).then((r) => r.json() as Promise<Array<{ document?: { name: string } }>>);
		for (const token of [user, admin]) expect((await query(token)).map((x) => x.document?.name.split('/').pop())).toEqual(['lb-top', 'lb-mid']);
		expect((await patchXp('lb-mid', 5, user)).status).toBe(403);
		expect((await patchXp('lb-mid', 0, admin)).status).toBe(200);
		expect((await query(user)).map((x) => x.document?.name.split('/').pop())).toEqual(['lb-top', expect.any(String)]);
	});

	it('the private email is readable by the admin and nobody else', async () => {
		const me = await bareUser('adm-lb2');
		await adminSet('users/lb-priv', { displayName: 'P' });
		await adminSet('users/lb-priv/private/profile', { email: 'secret@example.com' });
		expect((await call('users/lb-priv/private/profile', await idTokenOf(me.email))).status).toBe(403);
		expect((await call('users/lb-priv/private/profile', await adminToken())).status).toBe(200);
	});
});
