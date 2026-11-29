import { describe, expect, it } from 'vitest';
import { AUTH, PASSWORD, PATCHED, adminGet, adminSet, backend, denied, idTokenOf, restWrite, signedInUser, verifyEmail, waitForSession } from './helpers';
import { AnalyticsRepository } from '../../src/lib/features/admin/data/analytics';
import { deleteLesson, fixTitleIndex, getLesson, listLessons, saveLesson, type LessonForm } from '../../src/lib/features/admin/data/content';
import { parseImport, publishLesson } from '../../src/lib/features/admin/data/import';
import { saveOpportunity } from '../../src/lib/features/admin/data/learning';
import { loadLegacyOverview, loadLegacyRetention } from '../../src/lib/features/admin/data/legacy';

// The admin tabs ported in this round (Analytics, Retention, Learning, CMS, Import/Publish) against the REAL rules of the Flutter app.
// Every write below is made by the same data-port function the tab calls, so a refusal here is a refusal by the rules (the client-side
// path gate in domain/admin-writes.ts only allows these lessons and notifications paths, which the rules then judge).
const ADMIN = 'reikomuk@gmail.com';
const NOTIFICATIONS_PATCHED = process.env.ADMIN_NOTIFICATIONS_PATCHED === '1';

async function signInAdmin(): Promise<string> {
	await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: ADMIN, password: PASSWORD, returnSecureToken: true }) });
	const uid = await verifyEmail(ADMIN);
	expect(await (await backend()).signInWithEmail(ADMIN, PASSWORD)).toBe('ok');
	await waitForSession(uid);
	return uid;
}

const form = (over: Partial<LessonForm> = {}): LessonForm => ({ title: 'Le Petit Test', content: 'Bonjour. Ça va?', videoUrl: '', imageUrl: '', language: 'fr', difficulty: 'beginner', transcript: '[]', ...over });
const opportunity = (userId: string) => ({ userId, title: 'Try this lesson', message: 'It fits your level.', destination: '/lesson/abc' });

describe.runIf(PATCHED)('admin tabs through the real rules', () => {
	it('Analytics: only the verified admin can read the published dashboard; a missing dashboard reads as not deployed', async () => {
		const b = await backend();
		await signInAdmin();
		expect((await new AnalyticsRepository(b).latest()).kind).toBe('not-deployed');
		await adminSet('analyticsDashboard/current', { generation: 'g1', firstDate: '2026-11-01', lastDate: '2026-11-28', closedThrough: '2026-11-27', segments: ['all'] });
		await adminSet('analyticsDashboard/g1/windows/all~2969', { days: { '2026-11-26': { daily: { dau: 4 } } } });
		const repo = new AnalyticsRepository(b);
		const latest = await repo.latest();
		expect(latest.kind).toBe('ok');
		if (latest.kind !== 'ok') return;
		const report = await repo.load(latest.header, 'all', new Date('2026-11-26T00:00:00Z'), new Date('2026-11-26T00:00:00Z'));
		expect(report.count(new Date('2026-11-26T00:00:00Z'), 'dau')).toBe(4);
		await signedInUser('at-viewer', 'Viewer');
		expect((await new AnalyticsRepository(b).latest()).kind).toBe('denied');
		expect(await denied(b.adminGetDoc('analyticsDashboard/g1/windows/all~2969'))).toBe('permission-denied');
	});

	it('Retention and the legacy overview: the activeDays collection group and promo codes are admin only', async () => {
		const b = await backend();
		const u = await signedInUser('at-active', 'Active');
		const today = new Date();
		const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
		await adminSet(`users/${u.uid}/activeDays/${key}`, { date: key });
		expect(await denied(loadLegacyRetention(b))).toBe('permission-denied');
		expect(await denied(loadLegacyOverview(b))).toBe('permission-denied');
		await signInAdmin();
		const { report } = await loadLegacyRetention(b);
		expect(report.dau.total).toBeGreaterThanOrEqual(1);
		const overview = await loadLegacyOverview(b);
		expect(overview.total).toBeGreaterThanOrEqual(1);
	});

	it('CMS: a signed-in person cannot add, edit, repair or delete an admin lesson; the admin can, with the keys Flutter writes', async () => {
		const b = await backend();
		await signedInUser('at-cms', 'Cms');
		expect(await denied(saveLesson(b, form(), null))).toBe('permission-denied');
		expect(await denied(saveLesson(b, form({ videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }), null))).toBe('permission-denied');
		await adminSet('lessons/at-admin-lesson', { title: 'Admin lesson', userId: 'admin', language: 'fr' });
		expect(await denied(saveLesson(b, form({ title: 'Defaced' }), 'at-admin-lesson'))).toBe('permission-denied');
		expect(await denied(deleteLesson(b, 'at-admin-lesson'))).toBe('permission-denied');
		expect(await denied(fixTitleIndex(b))).toBe('permission-denied');
		expect(await adminGet('lessons/at-admin-lesson')).toMatchObject({ title: 'Admin lesson' });

		await signInAdmin();
		const r = await saveLesson(b, form({ videoUrl: 'https://youtu.be/dQw4w9WgXcQ?si=x' }), null);
		expect(r).toEqual({ ok: true, id: 'yt_dQw4w9WgXcQ' });
		const doc = await adminGet('lessons/yt_dQw4w9WgXcQ');
		expect(doc).toMatchObject({ title: 'Le Petit Test', title_lower: 'le petit test', content: 'Bonjour. Ça va?', language: 'fr', difficulty: 'beginner', sentences: ['Bonjour.', 'Ça va?'], transcript: [], isFavorite: false, progress: 0, userId: 'admin', imageUrl: null });
		expect(Object.keys(doc!).sort()).toEqual(['content', 'createdAt', 'difficulty', 'imageUrl', 'isFavorite', 'language', 'progress', 'sentences', 'title', 'title_lower', 'transcript', 'updatedAt', 'userId', 'videoUrl']);
		expect((await saveLesson(b, form({ title: 'Edited' }), 'at-admin-lesson')).ok).toBe(true);
		expect(await adminGet('lessons/at-admin-lesson')).toMatchObject({ title: 'Edited', userId: 'admin' });
		expect((await listLessons(b, 'edit')).map((x) => x.id)).toContain('at-admin-lesson');
		expect(await getLesson(b, 'at-admin-lesson')).toMatchObject({ title: 'Edited' });
		expect(await fixTitleIndex(b)).toBeGreaterThanOrEqual(2);
		await deleteLesson(b, 'at-admin-lesson');
		expect(await adminGet('lessons/at-admin-lesson')).toBeNull();
	});

	it('Import/Publish: a signed-in person cannot publish; the admin publishes the exact _publish map', async () => {
		const b = await backend();
		const parsed = parseImport(JSON.stringify([{ id: 'local1', title: ' Imported ', language: 'es', type: 'video', sentences: ['Hola.'], transcript: [{ start: 0, end: 1.5, text: 'Hola.' }], videoUrl: 'https://www.youtube.com/watch?v=9bZkp7q19f0', isLocal: true, userId: 'someone' }]));
		expect(parsed.ok).toBe(true);
		if (!parsed.ok) return;
		const c = parsed.lessons[0];
		expect(c.error).toBeNull();
		await signedInUser('at-import', 'Imp');
		expect(await denied(publishLesson(b, c))).toBe('permission-denied');
		expect(await adminGet('lessons/yt_9bZkp7q19f0')).toBeNull();
		await signInAdmin();
		expect(await publishLesson(b, c)).toBe('yt_9bZkp7q19f0');
		expect(await adminGet('lessons/yt_9bZkp7q19f0')).toMatchObject({ title: 'Imported', title_lower: 'imported', language: 'es', type: 'video', difficulty: 'intermediate', sentences: ['Hola.'], transcript: [{ start: 0, end: 1.5, text: 'Hola.' }], subtitleUrl: null, isLocal: false, isPublished: true, userId: 'admin' });
	});

	it('Learning: the admin adds a learning opportunity; a non-admin is refused once the notifications patch is applied', async () => {
		const b = await backend();
		const learner = await signedInUser('at-learner', 'Learner');
		await signInAdmin();
		expect(await saveOpportunity(b, opportunity(learner.uid))).toEqual({ ok: true });
		expect(await saveOpportunity(b, opportunity('at-nobody-here'))).toEqual({ ok: false, message: 'No user was found with that ID.' });
		const forger = await signedInUser('at-forger', 'Forger');
		const r = await saveOpportunity(b, opportunity(learner.uid));
		if (NOTIFICATIONS_PATCHED) {
			expect(r).toEqual({ ok: false, message: 'Could not save: an administrator account is required.' });
			// every other notification create is unchanged: a chat message notification to the learner still works
			const token = await idTokenOf(forger.email);
			expect((await restWrite(`users/${learner.uid}/notifications/at-msg-${Date.now()}`, { type: 'message', title: 'Hi', message: 'Hello', isRead: false, data: { senderId: forger.uid, chatId: 'c' } }, token)).status).toBe(200);
			expect((await restWrite(`users/${learner.uid}/notifications/at-forged-${Date.now()}`, { type: 'tip', title: 'x', message: 'y', isRead: false, data: { learningOpportunity: true } }, token)).status).toBe(403);
		} else {
			// The current rules let any signed-in person create any notification for anyone (Flutter's chat needs that), so they can also forge an
			// admin learning opportunity. backend-patches/firestore-admin-notifications.patch closes it (ADMIN_NOTIFICATIONS=1 npm run test:integration).
			expect(r).toEqual({ ok: true });
		}
	});

	it('the client gate refuses any other path before anything is sent, even for the admin', async () => {
		const b = await backend();
		const uid = await signInAdmin();
		expect(await denied(b.adminWrite([{ op: 'set', path: `users/${uid}`, data: { isPremium: true } }]))).toBe('permission-denied');
		expect(await denied(b.adminWrite([{ op: 'set', path: 'promo_codes/AT-X', data: { isClaimed: false } }]))).toBe('permission-denied');
		expect(await denied(b.adminWrite([{ op: 'set', path: 'lessons/a/comments/b', data: {} }]))).toBe('permission-denied');
		expect(await denied(b.adminWrite([{ op: 'add', path: `users/${uid}/vocabulary`, data: {} }]))).toBe('permission-denied');
		expect(await adminGet('promo_codes/AT-X')).toBeNull();
	});
});
