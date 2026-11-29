import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/static/public', () => ({ PUBLIC_FIREBASE_API_KEY: 'KEY', PUBLIC_FIREBASE_PROJECT_ID: 'proj' }));
const env = { browser: true, building: false };
vi.mock('$app/environment', () => env);

const { getPublicLesson, loadRemoteLesson } = await import('../../src/lib/features/reader/public-lesson');
const { load } = await import('../../src/routes/(app)/lesson/[id]/+page');

const STR = (s: string) => ({ stringValue: s });
const doc = (fields: Record<string, unknown>) => new Response(JSON.stringify({ fields }), { status: 200, headers: { 'content-type': 'application/json' } });
const notFound = () => new Response('{}', { status: 404 });
/** A Firestore REST fake: path -> response. */
const firestore = (docs: Record<string, () => Response>) =>
	vi.fn(async (url: string) => {
		const m = /\/documents\/(lessons|generated_lessons)\/([^?]+)\?/.exec(url)!;
		return (docs[`${m[1]}/${decodeURIComponent(m[2])}`] ?? notFound)();
	});

describe('non-bundled lessons, read anonymously from Firestore', () => {
	it('lessons/{id} is public; generated_lessons only with isPublic === true', async () => {
		const f = firestore({
			'lessons/a': () => doc({ title: STR('Story'), language: STR('fr'), type: STR('text'), content: STR('Bonjour. Salut.') }),
			'generated_lessons/pub': () => doc({ title: STR('Gen'), language: STR('en'), content: STR('Hi.'), isPublic: { booleanValue: true } }),
			'generated_lessons/priv': () => doc({ title: STR('Secret'), language: STR('en'), content: STR('No.'), isPublic: { booleanValue: false } })
		});
		expect((await getPublicLesson('a', f as never))?.source).toBe('lessons');
		expect((await getPublicLesson('pub', f as never))?.source).toBe('generated_lessons');
		expect(await getPublicLesson('priv', f as never)).toBeNull();
		for (const [, init] of f.mock.calls as unknown as Array<[string, RequestInit]>) expect(JSON.stringify(init.headers)).not.toMatch(/authorization/i);
	});

	it('only public or system lessons are indexable: a private lessons/{id} (a saved copy or AI story) is not', async () => {
		const bool = (b: boolean) => ({ booleanValue: b });
		const f = firestore({
			'lessons/priv': () => doc({ title: STR('P'), content: STR('Hi.'), userId: STR('u1'), isPublic: bool(false) }),
			'lessons/nofield': () => doc({ title: STR('N'), content: STR('Hi.'), userId: STR('u1') }),
			'lessons/pub': () => doc({ title: STR('Q'), content: STR('Hi.'), userId: STR('u1'), isPublic: bool(true) }),
			'lessons/sys': () => doc({ title: STR('S'), content: STR('Hi.'), userId: STR('system_podcast'), isPublic: bool(false) }),
			'lessons/lookalike': () => doc({ title: STR('L'), content: STR('Hi.'), userId: STR('systemic') }),
			'generated_lessons/gen': () => doc({ title: STR('G'), content: STR('Hi.'), isPublic: bool(true) })
		});
		const idx = async (id: string) => (await getPublicLesson(id, f as never))?.indexable;
		expect(await idx('priv')).toBe(false);
		expect(await idx('nofield')).toBe(false);
		expect(await idx('lookalike')).toBe(false);
		expect(await idx('pub')).toBe(true);
		expect(await idx('sys')).toBe(true);
		expect(await idx('gen')).toBe(true);
		expect(await loadRemoteLesson('priv', f as never)).toMatchObject({ status: 'found', indexable: false });
	});

	it('loadRemoteLesson: found (as a LessonView), missing, down', async () => {
		const f = firestore({ 'lessons/a': () => doc({ title: STR('Story'), language: STR('fr'), type: STR('text'), content: STR('Bonjour. Salut.') }) });
		const found = await loadRemoteLesson('a', f as never);
		expect(found).toMatchObject({ status: 'found', source: 'lessons', lesson: { id: 'a', title: 'Story', lang: 'fr', dir: 'ltr' } });
		expect(found.status === 'found' && found.lesson.chunks.length).toBeGreaterThan(0);
		expect(await loadRemoteLesson('nope', f as never)).toEqual({ status: 'missing' });
		expect(await loadRemoteLesson('x', (async () => new Response('', { status: 503 })) as never)).toEqual({ status: 'down' });
		expect(await loadRemoteLesson('x', (async () => { throw new TypeError('offline'); }) as never)).toEqual({ status: 'down' });
	});
});

describe('lesson route universal load', () => {
	const view = { id: 'story_en_1', title: 'T' };
	const catalog = (status: number) =>
		vi.fn(async () => (status === 200 ? new Response(JSON.stringify(view), { headers: { 'content-type': 'application/json' } }) : new Response('Not Found', { status })));
	const run = (fetch: unknown, id = 'story_en_1') => (load as (e: unknown) => Promise<any>)({ params: { id }, fetch });
	beforeEach(() => Object.assign(env, { browser: true, building: false }));

	it('a bundled id comes from /catalog/lessons/<id>.json, with no Firestore request', async () => {
		const f = catalog(200);
		expect(await run(f)).toEqual({ id: 'story_en_1', lesson: view, remote: null });
		expect(f).toHaveBeenCalledWith('/catalog/lessons/story_en_1.json');
	});
	it('ids are encoded in the JSON path', async () => {
		const f = catalog(200);
		await run(f, 'père et.fils');
		expect(f).toHaveBeenCalledWith(`/catalog/lessons/${encodeURIComponent('père et.fils')}.json`);
	});
	it('in the browser, a 404 (or an HTML answer) means "not bundled": the Firestore read is returned as a pending promise', async () => {
		// the Firestore read uses the global fetch (cross-origin, not SvelteKit's): stubbed, so nothing leaves the machine
		const fs = vi.fn(async () => notFound());
		vi.stubGlobal('fetch', fs);
		try {
			const r = await run(catalog(404), 'uuid-1');
			expect(r.lesson).toBeNull();
			expect(r.remote).toBeInstanceOf(Promise);
			expect(await r.remote).toEqual({ status: 'missing' });
			expect(String((fs.mock.calls[0] as unknown[])[0])).toContain('/documents/lessons/uuid-1?key=KEY');
			const html = vi.fn(async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }));
			expect(await (await run(html, 'uuid-2')).remote).toEqual({ status: 'missing' });
		} finally {
			vi.unstubAllGlobals();
		}
	});
	it('while prerendering, a non-bundled id is a 404 (no page is written for it)', async () => {
		Object.assign(env, { browser: false, building: true });
		await expect(run(catalog(404), 'stale')).rejects.toMatchObject({ status: 404 });
	});
});
