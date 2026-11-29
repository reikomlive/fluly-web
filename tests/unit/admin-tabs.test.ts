import { describe, expect, it } from 'vitest';
import { adminWriteAllowed, checkAdminWrites } from '../../src/lib/domain/admin-writes';
import { buildRetention, dayKey } from '../../src/lib/domain/admin-retention';
import { AnalyticsReport, AnalyticsRepository, windowId } from '../../src/lib/features/admin/data/analytics';
import { buildLesson, cleanTranscript, convertSrt, formFromDoc, listLessons } from '../../src/lib/features/admin/data/content';
import { parseImport, toCandidate } from '../../src/lib/features/admin/data/import';
import { destinationError, opportunityDoc, validateOpportunity } from '../../src/lib/features/admin/data/learning';
import { loadLegacyOverview } from '../../src/lib/features/admin/data/legacy';
import { rangeFor } from '../../src/lib/features/admin/analytics-view';

describe('admin write gate (domain/admin-writes.ts)', () => {
	it('allows exactly the paths the Flutter CMS, Import/Publish and Learning tabs write', () => {
		expect(adminWriteAllowed({ op: 'set', path: 'lessons/yt_abc', data: {} })).toBe(true);
		expect(adminWriteAllowed({ op: 'update', path: 'lessons/x1', data: {} })).toBe(true);
		expect(adminWriteAllowed({ op: 'delete', path: 'lessons/x1' })).toBe(true);
		expect(adminWriteAllowed({ op: 'add', path: 'lessons', data: {} })).toBe(true);
		expect(adminWriteAllowed({ op: 'add', path: 'users/u1/notifications', data: {} })).toBe(true);
	});
	it('refuses every other path, traversal and reserved ids', () => {
		for (const path of ['users/u1', 'promo_codes/X', 'lessons', 'lessons/a/comments/b', 'lessons/../users/u1', 'lessons/.', 'lessons/__x__', '/lessons/a', 'lessons/a/', 'lessons/a b', 'analyticsDashboard/current', 'users/u1/notifications/n1', ''])
			expect(adminWriteAllowed({ op: 'set', path, data: {} })).toBe(false);
		for (const path of ['users', 'users/u1/vocabulary', 'users/u1/notifications/x/y', 'promo_codes', 'users/../notifications'])
			expect(adminWriteAllowed({ op: 'add', path, data: {} })).toBe(false);
		expect(adminWriteAllowed({ op: 'delete', path: 'users/u1/notifications' } as never)).toBe(false);
	});
	it('rejects a whole batch when one write is not allowed, and empty or oversized batches', () => {
		expect(() => checkAdminWrites([{ op: 'set', path: 'lessons/a', data: {} }, { op: 'set', path: 'users/a', data: {} }])).toThrow(/not allowed/);
		expect(() => checkAdminWrites([])).toThrow();
		expect(() => checkAdminWrites(Array.from({ length: 451 }, (_, i) => ({ op: 'delete' as const, path: `lessons/l${i}` })))).toThrow();
	});
});

describe('Import/Publish validation (data/import.ts)', () => {
	const lesson = (over: Record<string, unknown> = {}) => ({ title: 'T', language: 'fr', type: 'text', content: 'Bonjour.', sentences: ['Bonjour.'], transcript: [], ...over });
	it('builds the exact _publish map, with yt_ ids for YouTube and the subtitle dropped', () => {
		const c = toCandidate(lesson({ videoUrl: 'https://youtu.be/9bZkp7q19f0?t=3', subtitleUrl: 'https://x/y.srt', difficulty: '', extra: 'ignored', userId: 'someone', isPublic: true }), 1);
		expect(c.error).toBeNull();
		expect(c.id).toBe('yt_9bZkp7q19f0');
		expect(Object.keys(c.data!).sort()).toEqual(['content', 'createdAt', 'difficulty', 'imageUrl', 'isFavorite', 'isLocal', 'isPublished', 'language', 'progress', 'sentences', 'subtitleUrl', 'title', 'title_lower', 'transcript', 'type', 'updatedAt', 'userId', 'videoUrl'].sort());
		expect(c.data).toMatchObject({ subtitleUrl: null, difficulty: 'intermediate', userId: 'admin', isLocal: false, isPublished: true });
	});
	it('refuses bad input with a reason', () => {
		expect(toCandidate(null, 1).error).toBeTruthy();
		expect(toCandidate(lesson({ title: '' }), 1).error).toMatch(/title/);
		expect(toCandidate(lesson({ language: 'xx-evil' }), 1).error).toMatch(/language/);
		expect(toCandidate(lesson({ type: 'Video/../x' }), 1).error).toMatch(/type/);
		expect(toCandidate(lesson({ videoUrl: '/storage/emulated/0/v.mp4' }), 1).error).toMatch(/device/);
		expect(toCandidate(lesson({ imageUrl: 'javascript:alert(1)' }), 1).error).toBeTruthy();
		expect(toCandidate(lesson({ transcript: [{ start: 0, end: 1, text: 'a', $serverTimestamp: true }] }), 1).error).toMatch(/\$/);
		expect(toCandidate(lesson({ transcript: [{ start: 0, end: 1, text: 'a', speaker: 'x' }] }), 1).data!.transcript).toEqual([{ start: 0, end: 1, text: 'a' }]);
		expect(toCandidate(lesson({ transcript: [{ start: 'x', end: 1, text: 'a' }] }), 1).error).toMatch(/seconds/);
		expect(toCandidate(lesson({ sentences: [{ $delete: true }] }), 1).error).toBeTruthy();
		expect(toCandidate(lesson({ content: { $geo: 1 } }), 1).error).toBeTruthy();
		expect(toCandidate(lesson({ videoUrl: 'https://youtube.com/watch?v=' }), 1).error).toMatch(/video id/);
	});
	it('reads one lesson, a list or {lessons: [...]}, and caps the input', () => {
		expect(parseImport('nope')).toEqual({ ok: false, error: 'This is not valid JSON.' });
		expect(parseImport('[]')).toMatchObject({ ok: false });
		expect(parseImport(JSON.stringify(lesson()))).toMatchObject({ ok: true, lessons: [{ n: 1 }] });
		expect(parseImport(JSON.stringify({ lessons: [lesson(), lesson()] }))).toMatchObject({ ok: true, lessons: [{ n: 1 }, { n: 2 }] });
		expect(parseImport(JSON.stringify(Array.from({ length: 201 }, () => lesson())))).toMatchObject({ ok: false });
	});
});

describe('CMS (data/content.ts)', () => {
	it('builds the document _save writes; new YouTube lessons get yt_<id>', () => {
		const b = buildLesson({ ...formFromDoc(null), title: ' Hello ', content: 'One. Two!', videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1', language: 'fr' }, true);
		expect(b).toMatchObject({ ok: true, id: 'yt_dQw4w9WgXcQ', data: { title: 'Hello', title_lower: 'hello', sentences: ['One.', 'Two!'], userId: 'admin', imageUrl: null, isFavorite: false, progress: 0 } });
		const edit = buildLesson({ ...formFromDoc({ title: 'A', content: 'B', language: 'French' }) }, false);
		expect(edit).toMatchObject({ ok: true, id: null, data: { language: 'fr', difficulty: 'intermediate' } });
		expect(edit.ok && 'createdAt' in edit.data).toBe(false);
	});
	it('validates the form', () => {
		const f = { ...formFromDoc(null), title: 'A', content: 'B', language: 'fr' };
		expect(buildLesson({ ...f, title: ' ' }, true)).toMatchObject({ ok: false });
		expect(buildLesson({ ...f, language: 'zz' }, true)).toMatchObject({ ok: false });
		expect(buildLesson({ ...f, difficulty: 'expert' }, true)).toMatchObject({ ok: false });
		expect(buildLesson({ ...f, imageUrl: 'data:text/html,x' }, true)).toMatchObject({ ok: false });
		expect(buildLesson({ ...f, transcript: '{' }, true)).toEqual({ ok: false, error: 'Invalid JSON Transcript.' });
		expect(buildLesson({ ...f, transcript: '[{"$serverTimestamp":true}]' }, true)).toMatchObject({ ok: false });
		expect(cleanTranscript([{ start: 1, end: 2, text: 'x', speaker: 'A' }], false)).toEqual([{ start: 1, end: 2, text: 'x', speaker: 'A' }]);
	});
	it('converts SRT and VTT like _convertSubtitleFormat', () => {
		expect(convertSrt('1\n00:00:01,000 --> 00:00:02,500\n<i>Hello</i>\nworld\n\n2\n00:00:03.000 --> 00:00:04.000\n42\n')).toEqual([{ start: 1, end: 2.5, text: 'Hello world' }]);
		expect(convertSrt('no timestamps')).toBeNull();
	});
	it('lists the newest 50, or a title_lower prefix search', async () => {
		const qs: unknown[] = [];
		const store = { adminQuery: async (q: unknown) => (qs.push(q), [{ id: 'a', path: 'lessons/a', data: { title: 'Candide' } }]), adminGetDoc: async () => null, adminWrite: async () => [] };
		expect(await listLessons(store, '')).toEqual([{ id: 'a', title: 'Candide', language: 'en', difficulty: 'unknown' }]);
		await listLessons(store, 'Cand');
		expect(qs).toEqual([
			{ path: 'lessons', orderBy: [['createdAt', 'desc']], limit: 50 },
			{ path: 'lessons', orderBy: [['title_lower', 'asc']], startAt: ['cand'], endAt: ['cand'], limit: 100 }
		]);
	});
});

describe('Learning tab (data/learning.ts)', () => {
	it('validates like _validateDestination, but only lesson ids the app can open', () => {
		expect(destinationError('/progress')).toBeNull();
		expect(destinationError('/lesson/abc_1')).toBeNull();
		expect(destinationError('/progress?x=1')).toBeNull();
		for (const d of ['', 'https://evil.example', '//evil.example/x', 'javascript:alert(1)', '/settings', '/lesson/', '/lesson/a/b']) expect(destinationError(d)).not.toBeNull();
		expect(validateOpportunity({ userId: 'a/b', title: 'x', message: 'y', destination: '/progress' }).userId).toBeTruthy();
		expect(validateOpportunity({ userId: 'u', title: 'x'.repeat(66), message: 'y', destination: '/progress' }).title).toBeTruthy();
	});
	it('writes the document Flutter adds', () => {
		expect(opportunityDoc({ userId: 'u', title: ' T ', message: ' M ', destination: ' /progress ' })).toEqual({ type: 'tip', title: 'T', message: 'M', timestamp: { $serverTimestamp: true }, isRead: false, actionUrl: '/progress', data: { source: 'admin', learningOpportunity: true } });
	});
});

describe('Analytics adapter (data/analytics.ts)', () => {
	it('answers not-deployed when analyticsDashboard/current is missing, denied on permission errors', async () => {
		expect((await new AnalyticsRepository({ adminGetDoc: async () => null }).latest()).kind).toBe('not-deployed');
		expect((await new AnalyticsRepository({ adminGetDoc: async () => ({ generation: 'g' }) }).latest()).kind).toBe('not-deployed');
		expect((await new AnalyticsRepository({ adminGetDoc: async () => Promise.reject(Object.assign(new Error(), { code: 'permission-denied' })) }).latest()).kind).toBe('denied');
		expect((await new AnalyticsRepository({ adminGetDoc: async () => Promise.reject(new Error('offline')) }).latest()).kind).toBe('error');
	});
	it('reads the week windows of a segment, clamped to the published range, and caches them per generation', async () => {
		const reads: string[] = [];
		const header = { generation: 'g1', firstDate: '2026-11-20', lastDate: '2026-11-28', closedThrough: '2026-11-27' };
		const store = { adminGetDoc: async (p: string) => (reads.push(p), p.endsWith('current') ? header : { days: { '2026-11-26': { daily: { dau: 3 }, cohorts: { account_d1: [10, 4, 2] } } } }) };
		const repo = new AnalyticsRepository(store);
		const l = await repo.latest();
		if (l.kind !== 'ok') throw new Error('expected ok');
		const r = await repo.load(l.header, 'all', new Date('2026-10-01T00:00:00Z'), new Date('2026-12-31T00:00:00Z'));
		const w1 = Math.floor(Date.UTC(2026, 10, 20) / 86_400_000 / 7);
		const w2 = Math.floor(Date.UTC(2026, 10, 28) / 86_400_000 / 7);
		expect(reads.slice(1)).toEqual(Array.from({ length: w2 - w1 + 1 }, (_, i) => `analyticsDashboard/g1/windows/${windowId('all', w1 + i)}`));
		const day = new Date('2026-11-26T00:00:00Z');
		expect(r.count(day, 'dau')).toBe(3);
		expect(r.retention(day, day, 'account', 1, false)).toMatchObject({ eligible: 10, retained: 4 });
		expect(r.retention(day, day, 'account', 1, true).retained).toBe(2);
		await repo.load(l.header, 'all', day, day);
		expect(reads.length).toBe(1 + (w2 - w1 + 1)); // cached
	});
	it('median session from the duration buckets (AnalyticsReport.medianSession)', () => {
		expect(AnalyticsReport.medianSession({ sessions: 3, session_0: 1, session_1: 1, session_2: 1 })).toBe(10);
		expect(AnalyticsReport.medianSession({})).toBeNull();
	});
	it('date ranges end yesterday (UTC) except for today', () => {
		const now = new Date('2026-11-29T12:00:00Z');
		expect(rangeFor('7', null, now)).toEqual({ start: new Date('2026-11-22T00:00:00Z'), end: new Date('2026-11-28T00:00:00Z'), previousStart: new Date('2026-11-15T00:00:00Z') });
		expect(rangeFor('today', null, now).start).toEqual(new Date('2026-11-29T00:00:00Z'));
	});
});

describe('legacy Retention and Analytics (domain/admin-retention.ts, data/legacy.ts)', () => {
	const now = new Date(2026, 10, 29, 15, 0);
	const k = (n: number) => dayKey(new Date(2026, 10, 29 + n));
	it('computes DAU, WAU, MAU, cohort retention, the funnel and premium health like RetentionCalculator.build', () => {
		const activity = new Map([
			['a', new Set([k(-10), k(-9), k(0)])],
			['b', new Set([k(-3)])],
			['p', new Set([k(-1), k(0)])]
		]);
		const r = buildRetention({
			now,
			activity,
			cohort: [
				{ uid: 'a', createdAt: new Date(2026, 10, 19, 9), isPremium: false },
				{ uid: 'b', createdAt: new Date(2026, 10, 26, 9), isPremium: false },
				{ uid: 'old', createdAt: new Date(2026, 10, 1, 9), isPremium: false }
			],
			premiumUids: new Set(['p']),
			premiumUsers: [
				{ uid: 'p', source: 'google_play', expiry: new Date(2026, 11, 2) },
				{ uid: 'q', source: null, expiry: null },
				{ uid: 'r', source: 'promo', expiry: new Date(2026, 10, 1) }
			]
		});
		expect(r.trackingStart).toBe(k(-10));
		expect(r.dau).toEqual({ total: 2, premium: 1, free: 1 });
		expect(r.wau).toEqual({ total: 3, premium: 1, free: 2 });
		expect(r.all.d1).toEqual({ eligible: 2, retained: 1, rate: 0.5 }); // a came back on day 1, b did not; "old" signed up before tracking
		expect(r.all.d7).toEqual({ eligible: 1, retained: 0, rate: 0 });
		expect(r.funnel).toEqual({ signups: 2, returned: 1, activeLast7Days: 2, premium: 0 });
		expect(r.premiumHealth).toEqual({ total: 3, bySource: { google_play: 1, unknown: 1, promo: 1 }, expiringIn7Days: 1, noExpiry: 1, expiredStillFlagged: 1 });
		expect(r.daily).toHaveLength(14);
		expect(r.daily.at(-1)).toEqual({ date: k(0), free: 1, premium: 1 });
		expect(r.stickiness).toBeCloseTo(2 / 3);
	});
	it('the legacy overview runs the same five queries and sums promo revenue in cents', async () => {
		const qs: unknown[] = [];
		const ts = (ms: number) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0 });
		const t = now.getTime();
		const store = {
			adminCount: async (q: unknown) => (qs.push(q), 7),
			adminQuery: async (q: { path: string }) => (qs.push(q), q.path === 'promo_codes' ? [{ id: 'c', path: 'promo_codes/c', data: { amount_paid: 1999.9 } }, { id: 'd', path: 'promo_codes/d', data: {} }] : [{ id: 'u', path: 'users/u', data: { createdAt: ts(t - 3600_000) } }, { id: 'v', path: 'users/v', data: { createdAt: ts(t - 2.5 * 86_400_000) } }, { id: 'w', path: 'users/w', data: { createdAt: '2026-11-29' } }])
		};
		const o = await loadLegacyOverview(store, now);
		expect(o).toEqual({ total: 7, premium: 7, active: 7, revenue: 19.99, newUsers: [0, 0, 0, 0, 1, 0, 1] });
		expect(qs).toHaveLength(5);
	});
});
