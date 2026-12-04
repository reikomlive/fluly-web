// Read-only, unauthenticated Firestore REST access for the public lesson collections (firestore.rules: `lessons` is `allow read: if true`,
// `generated_lessons` is readable when isPublic == true). Used by scripts/sync-firestore-lessons.ts. Never writes.

type FsValue = Record<string, unknown>;

/** Firestore REST typed value to a plain JS value. */
export function decodeValue(v: FsValue): unknown {
	if ('stringValue' in v) return v.stringValue;
	if ('integerValue' in v) return Number(v.integerValue);
	if ('doubleValue' in v) return v.doubleValue;
	if ('booleanValue' in v) return v.booleanValue;
	if ('nullValue' in v) return null;
	if ('timestampValue' in v) {
		// The shape the browser's decoder (src/lib/firebase/firestore-rest.ts) produces, so parseLesson reads a snapshot like a live document.
		const iso = v.timestampValue as string;
		const frac = /\.(\d+)Z$/.exec(iso);
		return { seconds: Math.floor(Date.parse(iso) / 1000), nanoseconds: frac ? Number(frac[1].padEnd(9, '0').slice(0, 9)) : 0 };
	}
	if ('referenceValue' in v) return v.referenceValue;
	if ('geoPointValue' in v) return v.geoPointValue;
	if ('bytesValue' in v) return v.bytesValue;
	if ('arrayValue' in v) return (((v.arrayValue as { values?: FsValue[] }).values) ?? []).map(decodeValue);
	if ('mapValue' in v) return decodeFields(((v.mapValue as { fields?: Record<string, FsValue> }).fields) ?? {});
	return null;
}

export function decodeFields(fields: Record<string, FsValue>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(fields)) out[k] = decodeValue(v);
	return out;
}

export interface RestOptions {
	projectId: string;
	apiKey: string;
	fetchImpl?: typeof fetch;
}

const base = (o: RestOptions) => `https://firestore.googleapis.com/v1/projects/${o.projectId}/databases/(default)/documents`;

async function post(o: RestOptions, method: string, body: unknown): Promise<unknown> {
	const f = o.fetchImpl ?? fetch;
	for (let attempt = 0; ; attempt++) {
		const res = await f(`${base(o)}:${method}?key=${o.apiKey}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
		if (res.ok) return res.json();
		if (attempt < 7 && (res.status === 429 || res.status >= 500)) {
			await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
			continue;
		}
		throw new Error(`Firestore ${method} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
	}
}

/** Every document of `collection` where `field == value`, in document-name order, `pageSize` per request. */
export async function fetchWhereEquals(o: RestOptions, collection: string, field: string, value: string | boolean, pageSize = 200): Promise<Array<Record<string, unknown>>> {
	const out: Array<Record<string, unknown>> = [];
	let after: string | null = null;
	for (;;) {
		const structuredQuery: Record<string, unknown> = {
			from: [{ collectionId: collection }],
			where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: typeof value === 'boolean' ? { booleanValue: value } : { stringValue: value } } },
			orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
			limit: pageSize
		};
		if (after) structuredQuery.startAt = { values: [{ referenceValue: after }], before: false };
		const rows = (await post(o, 'runQuery', { structuredQuery })) as Array<{ document?: { name: string; fields?: Record<string, FsValue> } }>;
		const docs = rows.filter((r) => r.document).map((r) => r.document!);
		for (const d of docs) out.push({ ...decodeFields(d.fields ?? {}), id: d.name.slice(d.name.lastIndexOf('/') + 1) });
		if (docs.length < pageSize) return out;
		after = docs[docs.length - 1].name;
	}
}
