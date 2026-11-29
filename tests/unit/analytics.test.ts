import { describe, expect, it } from 'vitest';
import { validAnalyticsBatch, validAnalyticsPreference } from '../../src/lib/domain/analytics-rules';
import { CONSENT_KEY, INSTALL_KEY, Journal, QUEUE_KEY, SIGNED_IN_KEY, type SendResult } from '../../src/lib/analytics/journal';
import { MemoryPrefs } from '../../src/lib/storage/prefs';

function make(opts: { result?: () => SendResult; prefs?: MemoryPrefs } = {}) {
	const prefs = opts.prefs ?? new MemoryPrefs();
	let n = 0;
	let t = 1_700_000_000_000;
	const sent: Array<{ id: string; payload: Record<string, unknown> }> = [];
	const prefWrites: Array<[string, boolean]> = [];
	const j = new Journal({
		prefs,
		uuid: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
		now: () => (t += 1000),
		version: 'web-1',
		send: async (id, payload) => {
			sent.push({ id, payload });
			return opts.result?.() ?? 'ok';
		},
		savePreference: async (uid, e) => void prefWrites.push([uid, e])
	});
	return { j, prefs, sent, prefWrites };
}

describe('analytics rules port', () => {
	const good = { install: '00000000-0000-4000-8000-000000000001', uid: '', preAuth: true, version: 'web-1', platform: 'web', rows: '[{"event":"foreground","at":1}]' };
	const id = '11111111-2222-4333-8444-555555555555';
	it('accepts a guest batch, rejects every way of breaking the rule', () => {
		expect(validAnalyticsBatch(id, good, null)).toBe(true);
		expect(validAnalyticsBatch('not-a-uuid', good, null)).toBe(false);
		expect(validAnalyticsBatch(id, { ...good, extra: 1 }, null)).toBe(false);
		expect(validAnalyticsBatch(id, { ...good, platform: 'Web' }, null)).toBe(false);
		expect(validAnalyticsBatch(id, { ...good, rows: '[]' }, null)).toBe(false);
		expect(validAnalyticsBatch(id, { ...good, rows: 'x'.repeat(4097) }, null)).toBe(false);
		expect(validAnalyticsBatch(id, { ...good, uid: 'u1', preAuth: false }, null)).toBe(false);
		expect(validAnalyticsBatch(id, { ...good, uid: 'u1', preAuth: false }, 'u1')).toBe(true);
		expect(validAnalyticsBatch(id, { ...good, uid: 'u1', preAuth: true }, 'u1')).toBe(false);
		expect(validAnalyticsBatch(id, { ...good, uid: 'u2', preAuth: false }, 'u1')).toBe(false);
	});
	it('analyticsPreferences: owner only, exactly {enabled: bool}', () => {
		expect(validAnalyticsPreference('u1', 'u1', { enabled: false })).toBe(true);
		expect(validAnalyticsPreference('u1', 'u2', { enabled: false })).toBe(false);
		expect(validAnalyticsPreference('u1', 'u1', { enabled: 'no' })).toBe(false);
		expect(validAnalyticsPreference('u1', 'u1', { enabled: true, x: 1 })).toBe(false);
	});
});

describe('Journal', () => {
	it('first launch on a new install, batches of 12 rows in the exact rule shape, platform web', async () => {
		const { j, sent, prefs } = make();
		j.start({ existingInstall: false, uid: '' });
		for (let i = 0; i < 11; i++) j.record('foreground');
		await new Promise((r) => setTimeout(r, 0));
		expect(sent).toHaveLength(1); // firstLaunch + 11 = 12 rows seals and uploads
		const { id, payload } = sent[0];
		expect(validAnalyticsBatch(id, payload, null)).toBe(true);
		expect(payload).toMatchObject({ uid: '', preAuth: true, platform: 'web', version: 'web-1' });
		expect(Object.keys(payload).sort()).toEqual(['install', 'platform', 'preAuth', 'rows', 'uid', 'version']);
		const rows = JSON.parse(payload.rows as string);
		expect(rows).toHaveLength(12);
		expect(rows[0]).toMatchObject({ event: 'firstLaunch' });
		expect(prefs.getString(INSTALL_KEY)).toBe(payload.install);
		expect(prefs.getStringList(QUEUE_KEY)).toEqual([]); // delivered batches leave the shared queue key
	});

	it('an existing install does not record firstLaunch', () => {
		const prefs = new MemoryPrefs();
		prefs.setString(INSTALL_KEY, '00000000-0000-4000-8000-0000000000aa');
		const { j } = make({ prefs });
		j.start({ existingInstall: true, uid: '' });
		j.record('foreground');
		j.seal();
		expect(JSON.parse(prefs.getStringList(QUEUE_KEY)![0]).rows.map((r: { event: string }) => r.event)).toEqual(['foreground']);
	});

	it('undelivered batches persist under the Flutter queue key and are retried', async () => {
		let fail = true;
		const m = make({ result: () => (fail ? 'retry' : 'ok') });
		m.j.start({ existingInstall: false, uid: '' });
		m.j.record('lessonStarted');
		await m.j.flush();
		expect(m.sent).toHaveLength(1);
		expect(m.prefs.getStringList(QUEUE_KEY)).toHaveLength(1);
		fail = false;
		await m.j.flush();
		expect(m.sent).toHaveLength(2); // same batch id again
		expect(m.sent[1].id).toBe(m.sent[0].id);
		expect(m.prefs.getStringList(QUEUE_KEY)).toEqual([]);
	});

	it('signed-in batches carry the uid and preAuth false; guest rows are sealed under uid "" first', async () => {
		const m = make();
		m.j.start({ existingInstall: false, uid: '' });
		m.j.record('lessonStarted');
		m.j.onAuth('u1'); // seals the guest rows (firstLaunch, lessonStarted) before switching account
		await new Promise((r) => setTimeout(r, 0));
		m.j.record('lessonCompleted');
		await m.j.flush();
		expect(m.sent.map((x) => x.payload.uid)).toEqual(['', 'u1']);
		expect(m.sent[0].payload.preAuth).toBe(true);
		expect(m.sent[1].payload.preAuth).toBe(false);
		expect(validAnalyticsBatch(m.sent[0].id, m.sent[0].payload, 'u1')).toBe(true);
		expect(validAnalyticsBatch(m.sent[1].id, m.sent[1].payload, 'u1')).toBe(true);
		expect(validAnalyticsBatch(m.sent[1].id, m.sent[1].payload, null)).toBe(false);
	});

	it('a queued batch of another account is not sent while someone else is signed in', async () => {
		const m = make({ result: () => 'retry' });
		m.j.start({ existingInstall: false, uid: 'u1' });
		m.j.record('lessonStarted');
		await m.j.flush(); // fails: stays queued with uid u1
		m.j.onAuth('u2');
		const before = m.sent.length;
		await new Promise((r) => setTimeout(r, 0));
		await m.j.flush();
		expect(m.sent.length).toBe(before); // nothing for u1 is sent as u2
	});

	it('consent: opting out clears rows and queue, stops recording and mirrors to analyticsPreferences', async () => {
		const { j, prefs, sent, prefWrites } = make();
		j.start({ existingInstall: false, uid: '' });
		j.onAuth('u1');
		j.record('lessonStarted');
		await new Promise((r) => setTimeout(r, 0));
		const sentBefore = sent.length;
		await j.setEnabled(false);
		expect(prefs.getBool(CONSENT_KEY)).toBe(false);
		expect(prefWrites).toEqual([['u1', false]]);
		j.record('lessonStarted');
		await j.flush();
		expect(prefs.getStringList(QUEUE_KEY)).toEqual([]);
		expect(sent).toHaveLength(sentBefore); // nothing is sent after the opt-out
	});

	it('a remote opt-out switches tracking off without writing the preference back', async () => {
		const { j, prefWrites } = make();
		j.start({ existingInstall: false, uid: '' });
		j.onAuth('u1');
		await j.applyRemotePreference(false);
		expect(j.enabled).toBe(false);
		expect(prefWrites).toEqual([]);
		await j.applyRemotePreference(true); // never turns tracking on by itself
		expect(j.enabled).toBe(false);
	});

	it('a stored opt-out keeps a new session silent from the start', () => {
		const prefs = new MemoryPrefs();
		prefs.setBool(CONSENT_KEY, false);
		const { j } = make({ prefs });
		j.start({ existingInstall: false, uid: '' });
		j.record('foreground');
		j.seal();
		expect(prefs.getStringList(QUEUE_KEY)).toBeNull();
	});

	it('permission-denied batches are dropped (they can never become valid)', async () => {
		const m = make({ result: () => 'denied' });
		m.j.start({ existingInstall: false, uid: '' });
		m.j.record('lessonStarted');
		await m.j.flush();
		expect(m.prefs.getStringList(QUEUE_KEY)).toEqual([]);
	});

	it('rows that would exceed the rule\'s 4096 characters are split across valid batches', async () => {
		const m2 = make();
		m2.j.start({ existingInstall: false, uid: '' });
		for (let i = 0; i < 11; i++) m2.j.record('language', { detail: 'x'.repeat(380), value: i });
		await new Promise((r) => setTimeout(r, 0));
		await m2.j.flush();
		expect(m2.sent.length).toBeGreaterThan(1);
		for (const s of m2.sent) expect(validAnalyticsBatch(s.id, s.payload, null)).toBe(true);
	});

	it('marks the install as having seen an account once someone signs in', () => {
		const m = make();
		m.j.start({ existingInstall: false, uid: '' });
		m.j.onAuth('u1');
		expect(m.prefs.getBool(SIGNED_IN_KEY)).toBe(true);
	});
});
