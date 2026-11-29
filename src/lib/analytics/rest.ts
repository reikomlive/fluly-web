// Guest analytics batches: unauthenticated Firestore REST create (the analyticsJournal rule allows uid == ''),
// so no Firebase SDK is downloaded for guests. `keepalive` lets the request finish while the page is closing.
import { PUBLIC_FIREBASE_API_KEY, PUBLIC_FIREBASE_PROJECT_ID } from '$env/static/public';
import type { SendResult } from './journal';

/** Integration suite only: the Firestore emulator's REST endpoint. */
const base = () =>
	import.meta.env.MODE === 'integration'
		? (globalThis as unknown as { process: { env: Record<string, string> } }).process.env.FIRESTORE_REST_BASE
		: `https://firestore.googleapis.com/v1/projects/${PUBLIC_FIREBASE_PROJECT_ID}/databases/(default)/documents`;

export async function sendGuestBatch(id: string, payload: Record<string, unknown>): Promise<SendResult> {
	try {
		const res = await fetch(
			`${base()}/analyticsJournal?documentId=${encodeURIComponent(id)}&key=${PUBLIC_FIREBASE_API_KEY}`,
			{
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				keepalive: true,
				body: JSON.stringify({
					fields: {
						install: { stringValue: payload.install },
						uid: { stringValue: '' },
						preAuth: { booleanValue: payload.preAuth },
						version: { stringValue: payload.version },
						platform: { stringValue: payload.platform },
						rows: { stringValue: payload.rows }
					}
				})
			}
		);
		if (res.ok || res.status === 409) return 'ok'; // 409: an earlier attempt of this batch landed
		return res.status === 403 || res.status === 400 ? 'denied' : 'retry';
	} catch {
		return 'retry';
	}
}
