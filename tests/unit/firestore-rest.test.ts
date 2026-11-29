import { describe, expect, it, vi } from 'vitest';

vi.mock('$env/static/public', () => ({ PUBLIC_FIREBASE_API_KEY: 'KEY', PUBLIC_FIREBASE_PROJECT_ID: 'proj' }));

const { decodeFields, getDocument, FirestoreUnavailableError } = await import('../../src/lib/firebase/firestore-rest');

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe('Firestore REST decoding', () => {
	it('decodes every value type, with Timestamps as {seconds, nanoseconds}', () => {
		const d = decodeFields({
			s: { stringValue: 'x' }, i: { integerValue: '42' }, f: { doubleValue: 1.5 }, b: { booleanValue: true }, n: { nullValue: null },
			t: { timestampValue: '2026-01-02T03:04:05.123456Z' },
			a: { arrayValue: { values: [{ stringValue: 'p' }, { integerValue: '1' }] } },
			e: { arrayValue: {} },
			m: { mapValue: { fields: { k: { stringValue: 'v' } } } }
		} as never);
		expect(d).toEqual({
			s: 'x', i: 42, f: 1.5, b: true, n: null,
			t: { seconds: Date.UTC(2026, 0, 2, 3, 4, 5) / 1000, nanoseconds: 123456000 },
			a: ['p', 1], e: [], m: { k: 'v' }
		});
	});
});

describe('getDocument', () => {
	it('is unauthenticated: no authorization header, public key in the query', async () => {
		const f = vi.fn(async () => json(200, { fields: { title: { stringValue: 'T' } } }));
		expect(await getDocument('lessons', 'a b/c', f as never)).toEqual({ title: 'T' });
		const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toContain('/lessons/a%20b%2Fc?key=KEY');
		expect(JSON.stringify(init.headers)).not.toMatch(/authorization/i);
	});
	it('404 and 403 (rules) are "not found"; 5xx and network errors are outages', async () => {
		expect(await getDocument('lessons', 'x', (async () => json(404, {})) as never)).toBeNull();
		expect(await getDocument('generated_lessons', 'x', (async () => json(403, {})) as never)).toBeNull();
		await expect(getDocument('lessons', 'x', (async () => json(500, {})) as never)).rejects.toBeInstanceOf(FirestoreUnavailableError);
		await expect(getDocument('lessons', 'x', (async () => { throw new Error('down'); }) as never)).rejects.toBeInstanceOf(FirestoreUnavailableError);
	});
});
