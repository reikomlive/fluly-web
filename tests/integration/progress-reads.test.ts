import { describe, expect, it } from 'vitest';
import { evidenceFromDocs } from '../../src/lib/domain/mastery-engine';
import { proofFromAttempts } from '../../src/lib/domain/learning-proof';
import { PASSWORD, adminSet, backend, denied, signedInUser, waitForSession } from './helpers';

// The reads behind the progress screen (mastery dashboard, learning proof card, weekly chart) under the real rules.
describe('progress reads', () => {
	it('mastery evidence, placement attempts and the activity log are read by their owner only', async () => {
		const b = await backend();
		const me = await signedInUser('pr-me', 'Me');
		const other = await signedInUser('pr-o', 'O');
		const t = new Date('2026-03-01T00:00:00Z');
		await adminSet(`users/${me.uid}/masteryEvidence/e1`, { userId: me.uid, language: 'es', ability: 'readingComprehension', score: 0.8, reliability: 0.9, occurredAt: t, source: 'sentence_quiz', sourceId: 'q', description: 'd', taskId: 'read_short_text', metadata: {} });
		await adminSet(`users/${me.uid}/masteryEvidence/e2`, { userId: me.uid, language: 'fr', ability: 'pronunciation', score: 0.5, reliability: 0.5, occurredAt: t, source: 's', sourceId: 'q', description: 'd', metadata: {} });
		await adminSet(`users/${me.uid}/placementProfiles/es/attempts/a1`, { completedAt: t, bankVersion: 'v1', overallLevel: 'A2', overallTheta: -0.5, domains: {} });
		await adminSet(`users/${me.uid}/activity_log/2026-03-01`, { totalXP: 10, totalMinutes: 5, lessonsInteracted: ['x'] });
		// the other person cannot read them (signed in as `other`, the last user created)
		expect(await denied(b.getPlacementAttempts(me.uid, 'es'))).toBe('permission-denied');
		expect(await denied(b.getActivityLogs(me.uid, ['2026-03-01']))).toBe('permission-denied');
		expect(await new Promise<string>((resolve) => b.watchMasteryEvidence(me.uid, 'es', () => resolve('read'), (e) => resolve((e as { code?: string }).code ?? 'error')))).toBe('permission-denied');
		expect(other.uid).not.toBe(me.uid);
		// the owner reads them
		expect(await (await backend()).signInWithEmail(me.email, PASSWORD)).toBe('ok');
		await waitForSession(me.uid);
		const docs = await new Promise<Array<{ id: string; data: Record<string, unknown> }>>((resolve) => b.watchMasteryEvidence(me.uid, 'es', resolve));
		expect(evidenceFromDocs(docs).map((e) => e.id)).toEqual(['e1']); // only Spanish
		expect(proofFromAttempts(await b.getPlacementAttempts(me.uid, 'es'))?.latestLevel).toBe('A2');
		expect((await b.getActivityLogs(me.uid, ['2026-03-01', '2026-03-02']))['2026-03-01']).toMatchObject({ totalXP: 10 });
		expect((await b.getActivityLogs(me.uid, ['2026-03-02']))['2026-03-02']).toBeNull();
	});
});
