// Unauthenticated Firestore REST reads. The server holds NO credentials: the existing rules are the only
// authority (public read on `lessons` and `generated_lessons`). The key is the public web API key.
import { PUBLIC_FIREBASE_API_KEY, PUBLIC_FIREBASE_PROJECT_ID } from '$env/static/public';
import type { TimestampLike } from '../domain/lesson';

export class FirestoreUnavailableError extends Error {}

type RestValue =
	| { nullValue: null }
	| { booleanValue: boolean }
	| { integerValue: string }
	| { doubleValue: number | string }
	| { timestampValue: string }
	| { stringValue: string }
	| { bytesValue: string }
	| { referenceValue: string }
	| { geoPointValue: { latitude: number; longitude: number } }
	| { arrayValue: { values?: RestValue[] } }
	| { mapValue: { fields?: Record<string, RestValue> } };

export function decodeValue(v: RestValue): unknown {
	if ('nullValue' in v) return null;
	if ('booleanValue' in v) return v.booleanValue;
	if ('integerValue' in v) return Number(v.integerValue);
	if ('doubleValue' in v) return typeof v.doubleValue === 'string' ? Number(v.doubleValue) : v.doubleValue;
	if ('timestampValue' in v) {
		const ms = Date.parse(v.timestampValue);
		const frac = /\.(\d+)Z$/.exec(v.timestampValue);
		const nanos = frac ? Number(frac[1].padEnd(9, '0').slice(0, 9)) : 0;
		return { seconds: Math.floor(ms / 1000), nanoseconds: nanos } satisfies TimestampLike;
	}
	if ('stringValue' in v) return v.stringValue;
	if ('bytesValue' in v) return v.bytesValue;
	if ('referenceValue' in v) return v.referenceValue;
	if ('geoPointValue' in v) return v.geoPointValue;
	if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(decodeValue);
	if ('mapValue' in v) return decodeFields(v.mapValue.fields ?? {});
	return null;
}

export function decodeFields(fields: Record<string, RestValue>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(fields)) out[k] = decodeValue(v);
	return out;
}

const base = () =>
	process.env.FIRESTORE_REST_BASE ??
	`https://firestore.googleapis.com/v1/projects/${PUBLIC_FIREBASE_PROJECT_ID}/databases/(default)/documents`;

/**
 * GET one document. null when it does not exist or the rules deny an anonymous read (403/404);
 * throws FirestoreUnavailableError for anything transient so the caller never caches a false 404.
 */
export async function getDocument(
	collection: 'lessons' | 'generated_lessons',
	id: string,
	fetchFn: typeof fetch = fetch
): Promise<Record<string, unknown> | null> {
	const url = `${base()}/${collection}/${encodeURIComponent(id)}?key=${PUBLIC_FIREBASE_API_KEY}`;
	let res: Response;
	try {
		res = await fetchFn(url, { signal: AbortSignal.timeout(4000), headers: { accept: 'application/json' } });
	} catch (e) {
		throw new FirestoreUnavailableError(`Firestore REST request failed: ${(e as Error).message}`);
	}
	if (res.status === 404 || res.status === 403) return null;
	if (!res.ok) throw new FirestoreUnavailableError(`Firestore REST ${res.status}`);
	const body = (await res.json()) as { fields?: Record<string, RestValue> };
	return decodeFields(body.fields ?? {});
}
