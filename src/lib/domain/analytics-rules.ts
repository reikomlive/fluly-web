// firestore.rules:85-102 (analyticsJournal and analyticsPreferences), evaluated on plain values. Used by the fake
// backend and unit tests so the journal's shape is checked against the real rule text, not against itself.
const UUID_LIKE = /^[0-9a-f-]{36}$/;
const PLATFORMS = ['android', 'iOS', 'macOS', 'windows', 'linux', 'web', 'fuchsia'];
const KEYS = ['install', 'uid', 'preAuth', 'version', 'platform', 'rows'];

/** `allow create` on analyticsJournal/{batchId}. `authUid` is request.auth.uid (null when signed out). */
export function validAnalyticsBatch(batchId: string, data: Record<string, unknown>, authUid: string | null): boolean {
	const keys = Object.keys(data);
	if (!UUID_LIKE.test(batchId)) return false;
	if (!KEYS.every((k) => keys.includes(k)) || !keys.every((k) => KEYS.includes(k))) return false;
	if (typeof data.install !== 'string' || !UUID_LIKE.test(data.install)) return false;
	if (typeof data.uid !== 'string' || data.uid.length > 128) return false;
	const signedForBatch = data.uid === '' || (authUid !== null && data.uid === authUid);
	if (!signedForBatch) return false;
	if (typeof data.preAuth !== 'boolean' || (data.preAuth && data.uid !== '')) return false;
	if (typeof data.version !== 'string' || data.version.length > 40) return false;
	if (typeof data.platform !== 'string' || !PLATFORMS.includes(data.platform)) return false;
	return typeof data.rows === 'string' && data.rows.length > 2 && data.rows.length <= 4096;
}

/** `allow create, update` on analyticsPreferences/{userId}. */
export function validAnalyticsPreference(userId: string, authUid: string | null, data: Record<string, unknown>): boolean {
	return authUid === userId && Object.keys(data).length === 1 && typeof data.enabled === 'boolean';
}
