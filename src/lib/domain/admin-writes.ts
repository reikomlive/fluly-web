// The only Firestore paths the admin data ports (features/admin/data/*) may write. The Flutter tabs they port write exactly these:
//  - Content CMS and Import/Publish: `lessons/{id}` (set, update, delete) and `lessons` (add with an automatic id)
//  - Learning (push_notifications_tab.dart): `users/{uid}/notifications` (add)
// The rules are what really protect the data (tests/integration/admin-tabs.test.ts); this gate makes sure no bug or crafted
// import file in the web client can turn an admin session into a write anywhere else. It is checked by the real and the fake backend
// before anything is sent.

export type AdminWrite =
	| { op: 'set' | 'update'; path: string; data: Record<string, unknown> }
	| { op: 'add'; path: string; data: Record<string, unknown> }
	| { op: 'delete'; path: string };

/** A Firestore document id the ports may name: no slash, no dots-only id, no reserved `__x__` form, 1 to 128 safe characters. */
export const SAFE_DOC_ID = /^(?!__.*__$)(?!\.{1,2}$)[A-Za-z0-9_-]{1,128}$/;

const segments = (path: string): string[] | null => {
	if (typeof path !== 'string' || path.length === 0 || path.length > 512 || path.startsWith('/') || path.endsWith('/')) return null;
	const parts = path.split('/');
	return parts.every((p) => SAFE_DOC_ID.test(p)) ? parts : null;
};

export function adminWriteAllowed(w: AdminWrite): boolean {
	const p = segments(w.path);
	if (!p) return false;
	if (w.op === 'add') {
		if (p.length === 1) return p[0] === 'lessons';
		return p.length === 3 && p[0] === 'users' && p[2] === 'notifications';
	}
	return p.length === 2 && p[0] === 'lessons';
}

/** Firestore batches hold 500 writes; the ports never send more than this in one call. */
export const ADMIN_BATCH_LIMIT = 450;

export function checkAdminWrites(ops: AdminWrite[]): void {
	if (ops.length === 0 || ops.length > ADMIN_BATCH_LIMIT) throw Object.assign(new Error('Too many writes in one batch.'), { code: 'invalid-argument' });
	for (const w of ops) if (!adminWriteAllowed(w)) throw Object.assign(new Error(`Write not allowed: ${String(w.path)}`), { code: 'permission-denied' });
}
