import { describe, expect, it } from 'vitest';
import { Journal } from '../../src/lib/analytics/journal';
import { sendGuestBatch } from '../../src/lib/analytics/rest';
import { getPublicLesson } from '../../src/lib/features/reader/public-lesson';
import { getDocument } from '../../src/lib/firebase/firestore-rest';
import { MemoryPrefs } from '../../src/lib/storage/prefs';
import { PATCHED, adminGet, adminList, adminSet, backend, denied, signedInUser } from './helpers';

const newJournal = (prefs: MemoryPrefs, send: ConstructorParameters<typeof Journal>[0]['send']) => new Journal({ prefs, uuid: () => crypto.randomUUID(), now: () => Date.now(), version: '1.0.0+web', send });

describe('analytics journal', () => {
	it('a signed-in batch from the real Journal passes the analyticsJournal create rule', async () => {
		const b = await backend();
		const { uid } = await signedInUser('an');
		const j = newJournal(new MemoryPrefs(), (id, p) => b.sendAnalyticsBatch(id, p));
		j.start({ existingInstall: false, uid });
		j.record('lessonStarted');
		j.record('language', { detail: 'es' });
		j.record('lessonCompleted');
		await j.flush();
		const ids = await adminList('analyticsJournal');
		expect(ids.length).toBeGreaterThan(0);
		const rows = await Promise.all(ids.map((id) => adminGet(`analyticsJournal/${id}`)));
		const mine = rows.find((r) => r?.uid === uid);
		expect(mine).toMatchObject({ uid, platform: 'web', version: '1.0.0+web', preAuth: false });
		expect(String(mine?.rows)).toContain('lessonCompleted');
	});

	it('guest batches over unauthenticated REST are accepted; invalid ones are refused as "denied"', async () => {
		const id = crypto.randomUUID();
		const ok = { install: crypto.randomUUID(), uid: '', preAuth: true, version: '1.0.0+web', platform: 'web', rows: '[{"event":"foreground","at":1}]' };
		expect(await sendGuestBatch(id, ok)).toBe('ok');
		expect(await sendGuestBatch(id, ok)).toBe('ok'); // 409 on the retry of a batch that already landed
		expect(await adminGet(`analyticsJournal/${id}`)).toMatchObject({ uid: '', platform: 'web', preAuth: true });
		expect(await sendGuestBatch(crypto.randomUUID(), { ...ok, platform: 'plan9' })).toBe('denied');
		expect(await sendGuestBatch('not-a-uuid', ok)).toBe('denied');
		expect(await sendGuestBatch(crypto.randomUUID(), { ...ok, rows: 'x'.repeat(5000) })).toBe('denied');
	});

	it('a signed-in user cannot send a batch for another uid, nor a preAuth batch with a uid', async () => {
		const b = await backend();
		const a = await signedInUser('aa');
		const base = { install: crypto.randomUUID(), preAuth: false, version: '1.0.0+web', platform: 'web', rows: '[{"event":"foreground","at":1}]' };
		expect(await b.sendAnalyticsBatch(crypto.randomUUID(), { ...base, uid: 'someone-else' })).toBe('denied');
		expect(await b.sendAnalyticsBatch(crypto.randomUUID(), { ...base, uid: a.uid, preAuth: true })).toBe('denied');
		expect(await b.sendAnalyticsBatch(crypto.randomUUID(), { ...base, uid: a.uid })).toBe('ok');
	});

	it('the analytics preference is private to its owner and holds only {enabled}', async () => {
		const b = await backend();
		const a = await signedInUser('pref');
		expect(await b.getAnalyticsEnabled(a.uid)).toBeNull();
		await b.setAnalyticsEnabled(a.uid, false);
		expect(await b.getAnalyticsEnabled(a.uid)).toBe(false);
		await b.setAnalyticsEnabled(a.uid, true);
		expect(await adminGet(`analyticsPreferences/${a.uid}`)).toEqual({ enabled: true });
		await signedInUser('pref2');
		expect(await denied(b.setAnalyticsEnabled(a.uid, false))).toBe('permission-denied');
	});
});

describe('browser reads of non-bundled lessons: unauthenticated REST of lessons and generated_lessons', () => {
	it('a public lesson and a public generated lesson are served; a private generated lesson and unknown ids are null', async () => {
		await adminSet('lessons/ssr_pub', { title: 'Public', language: 'es', type: 'text', content: 'Hola mundo.', userId: 'someone', createdAt: new Date('2026-01-01T00:00:00Z') });
		await adminSet('generated_lessons/ssr_gen_pub', { title: 'Gen public', language: 'fr', type: 'text', content: 'Bonjour.', isPublic: true, userId: 'u' });
		await adminSet('generated_lessons/ssr_gen_priv', { title: 'Gen private', language: 'fr', type: 'text', content: 'Secret.', isPublic: false, userId: 'u' });
		expect((await getPublicLesson('ssr_pub'))?.source).toBe('lessons');
		expect((await getPublicLesson('ssr_pub'))?.lesson.title).toBe('Public');
		expect((await getPublicLesson('ssr_gen_pub'))?.source).toBe('generated_lessons');
		// The rules let anyone read generated_lessons (the file says "public read since you filter by isPublic in the query"), so the
		// private document IS returned by the raw REST read; the privacy of the text comes from public-lesson.ts checking isPublic.
		expect(await getDocument('generated_lessons', 'ssr_gen_priv')).toEqual(PATCHED ? null : expect.anything());
		expect(await getPublicLesson('ssr_gen_priv')).toBeNull();
		expect(await getPublicLesson('does_not_exist')).toBeNull();
	});
});
