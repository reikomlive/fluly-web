import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Evidence, MasteryAbility } from '../../src/lib/domain/mastery';
import { ABILITIES, buildMasteryProfile, cefrLevelFor } from '../../src/lib/domain/mastery-engine';

const input = JSON.parse(readFileSync('tests/unit/fixtures/mastery-golden.input.json', 'utf8')) as { nowMs: number; scenarios: Array<{ language: string; evidence: Array<Record<string, any>>; vocabulary: Array<Record<string, any>> }> };
const golden = JSON.parse(readFileSync('tests/unit/fixtures/mastery-golden.json', 'utf8')) as Array<{ abilities: Record<string, any>; canDo: Array<any>; recent: string[] }>;
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9);

describe('MasteryEngine port = the real Dart engine (60 scenarios, tests/unit/fixtures/mastery-golden.*)', () => {
	input.scenarios.forEach((sc, i) => {
		it(`scenario ${i}: ${sc.evidence.length} records, ${sc.vocabulary.length} words`, () => {
			const evidence: Evidence[] = sc.evidence.map((e) => ({ id: e.id, userId: 'u', language: e.language, ability: e.ability as MasteryAbility, score: e.score, reliability: e.reliability, occurredAt: new Date(e.occurredAtMs), source: e.source, sourceId: 's', description: 'd', taskId: e.taskId, metadata: e.metadata }));
			const p = buildMasteryProfile({ language: sc.language, evidence, vocabulary: sc.vocabulary.map((v) => ({ language: v.language, status: v.status, lastReviewed: new Date(v.lastReviewedMs) })), now: new Date(input.nowMs) });
			const g = golden[i];
			for (const ab of ABILITIES) {
				const a = p.abilities[ab];
				const e = g.abilities[ab];
				close(a.score, e.score);
				close(a.confidence, e.confidence);
				expect(a.evidenceCount).toBe(e.evidenceCount);
				expect(a.cefrLevel).toBe(e.cefr);
				expect(a.latestEvidenceAt?.getTime() ?? null).toBe(e.latestMs);
			}
			expect(p.canDo.map((c) => c.taskId)).toEqual(g.canDo.map((c) => c.taskId));
			p.canDo.forEach((c, k) => {
				close(c.progress, g.canDo[k].progress);
				expect(c.achieved).toBe(g.canDo[k].achieved);
				expect(c.evidenceCount).toBe(g.canDo[k].evidenceCount);
			});
			expect(p.recentEvidence.map((r) => r.id)).toEqual(g.recent);
		});
	});
	it('level thresholds', () => {
		expect(cefrLevelFor(0.9, 0.1)).toBe('Building evidence');
		expect([0.29, 0.3, 0.43, 0.56, 0.69, 0.8, 0.9].map((s) => cefrLevelFor(s, 0.5))).toEqual(['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
	});
});
