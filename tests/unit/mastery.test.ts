import { describe, expect, it } from 'vitest';
import { buildEvidence, evidenceToMap, quizEvidence, readingCompletionEvidence, recalibrates, recalibrationUpdate, sha1Hex } from '../../src/lib/domain/mastery';

const at = new Date('2026-03-01T10:00:00Z');
const input = { userId: 'u1', language: 'ES', ability: 'grammarPatterns' as const, score: 1.4, reliability: 0.8, source: 'sentence_quiz', sourceId: 'a1_u1', description: 'x', occurredAt: at, attemptId: 'att1' };

describe('mastery evidence', () => {
	it('the id is sha1("source|sourceId|ability|attempt"), scores are clamped and the language lower-cased', async () => {
		expect(await sha1Hex('abc')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
		const e = await buildEvidence(input);
		expect(e.id).toBe(await sha1Hex('sentence_quiz|a1_u1|grammarPatterns|att1'));
		expect(e).toMatchObject({ language: 'es', score: 1, reliability: 0.8, taskId: null });
		expect(evidenceToMap(e)).toMatchObject({ occurredAt: { $timestamp: '2026-03-01T10:00:00.000Z' }, ability: 'grammarPatterns', metadata: {} });
		expect(Object.keys(evidenceToMap(e)).sort()).toEqual(['ability', 'description', 'language', 'metadata', 'occurredAt', 'reliability', 'score', 'source', 'sourceId', 'taskId', 'userId']);
	});

	it('quiz evidence: grammar, communicative task (A1 levels get the can-do task) and reading when there are target to native questions', () => {
		const ev = quizEvidence({ userId: 'u', language: 'es', levelId: 'A1_unit1', correct: 7, total: 10, targetToNative: 4 });
		expect(ev.map((x) => [x.ability, x.reliability, x.taskId])).toEqual([['grammarPatterns', 0.8, 'build_basic_sentences'], ['communicativeTasks', 0.65, 'complete_a1_communicative_task'], ['readingComprehension', 0.65, 'read_short_text']]);
		expect(ev[0].description).toBe('Built sentences with 70% accuracy');
		expect(quizEvidence({ userId: 'u', language: 'es', levelId: 'b1', correct: 0, total: 0, targetToNative: 0 }).map((x) => x.taskId)).toEqual(['build_basic_sentences', null]);
	});
	it('reading completion does not count toward mastery', async () => {
		const i = readingCompletionEvidence({ userId: 'u', language: 'es', lessonId: 'l1', title: 'T', difficulty: 'a1', content: 'uno dos  tres' });
		expect(i.metadata).toMatchObject({ countsTowardMastery: false, evidenceKind: 'content_exposure', wordCount: 3 });
		expect(recalibrates(await buildEvidence(i))).toBe(false);
	});
});

describe('quiet recalibration (recalibrateFromEvidence)', () => {
	it('moves the domain estimate by the evidence and recomputes the overall level', async () => {
		const e = await buildEvidence({ ...input, score: 1, reliability: 1 });
		const u = recalibrationUpdate(null, e)!;
		// old theta -1.35 with information 0.7; evidence theta (1-0.5)*4 = 2 with added information 0.08 + 0.42
		const information = 0.7 + 0.5;
		const theta = (-1.35 * 0.7 + 2 * 0.5) / information;
		const g = (u.domains as Record<string, Record<string, unknown>>).grammar;
		expect(g.theta).toBeCloseTo(theta, 12);
		expect(g.information).toBeCloseTo(information, 12);
		expect(g).toMatchObject({ responses: 1, lastEvidenceSource: 'sentence_quiz' });
		expect(u).toMatchObject({ language: 'es', calibrationSource: 'real_usage', isProvisional: true, lastCalibratedAt: { $serverTimestamp: true } });
		expect(u.overallTheta).toBeCloseTo((theta + 3 * -1.35) / 4, 12);
		// a second piece of evidence builds on the stored estimate
		const stored = { domains: { grammar: { ...g, lastEvidenceAt: undefined } } };
		const u2 = recalibrationUpdate(stored, e)!;
		expect((u2.domains as Record<string, Record<string, unknown>>).grammar.responses).toBe(2);
	});
	it('skips placement, reading completion, uncounted evidence and abilities without a domain', async () => {
		for (const patch of [{ source: 'reviewed_placement_bank' }, { source: 'reading_completion' }, { source: 'podcast_comprehension' }, { metadata: { countsTowardMastery: false } }, { ability: 'communicativeTasks' as const }, { ability: 'pronunciation' as const }]) {
			expect(recalibrationUpdate(null, await buildEvidence({ ...input, ...patch })), JSON.stringify(patch)).toBeNull();
		}
	});
});
