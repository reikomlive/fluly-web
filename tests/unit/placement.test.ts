import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PlacementEngine, cefrForTheta, initialAssessmentDocs, isMeasurementApproved, learnerPriorDoc, normalizedLevel, parsePlacementItem, thetaForCefr } from '../../src/lib/domain/placement';
import { parseBanks, runScenario, type Data, type Scenario } from './placement-golden-helpers';

const fx = JSON.parse(readFileSync(new URL('./fixtures/placement-golden.json', import.meta.url), 'utf8')) as Data & { scenarios: Array<Scenario & { golden: unknown }> };
const banks = parseBanks(fx);

function close(a: unknown, b: unknown, path: string): void {
	if (typeof a === 'number' && typeof b === 'number') return expect(Math.abs(a - b), path).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(b)));
	if (a && typeof a === 'object' && b && typeof b === 'object') {
		expect(Object.keys(a as object).sort(), path).toEqual(Object.keys(b as object).sort());
		for (const k of Object.keys(b as object)) close((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
		return;
	}
	expect(a, path).toEqual(b);
}

describe('placement engine matches the real Dart PlacementEngine', () => {
	it(`${fx.scenarios.length} scenarios (4 banks, 8 start levels, 5 answer policies): items chosen, stops, estimates, levels, bank versions`, () => {
		for (const [i, s] of (fx.scenarios as Array<Scenario & { golden: unknown }>).entries()) {
			const mine = JSON.parse(JSON.stringify(runScenario(banks, s)));
			close(mine, s.golden, `scenario ${i} ${JSON.stringify({ bank: s.bank, level: s.level, policy: s.policy })}`);
		}
	});
});

describe('placement rules', () => {
	const good = { id: 'x', language: 'es', domain: 'grammar', format: 'multipleChoice', difficulty: 0, discrimination: 1, prompt: 'p', options: ['a', 'b'], correctIndex: 1, reviewStatus: 'approvedHuman', bankVersion: 'v1', reviewerId: 'r', reviewedAt: '2026-01-01T00:00:00Z' };
	it('only human-approved, complete, in-range items measure', () => {
		const ok = (m: Record<string, unknown>) => isMeasurementApproved(parsePlacementItem('x', 'es', { ...good, ...m }));
		expect(ok({})).toBe(true);
		expect(ok({ reviewStatus: 'aiCandidate' })).toBe(false);
		expect(ok({ reviewerId: ' ' })).toBe(false);
		expect(ok({ reviewedAt: null })).toBe(false);
		expect(ok({ options: ['a', 'A '] })).toBe(false);
		expect(ok({ options: ['a'] })).toBe(false);
		expect(ok({ correctIndex: 2 })).toBe(false);
		expect(ok({ difficulty: 3.1 })).toBe(false);
		expect(ok({ discrimination: 0.3 })).toBe(false);
		expect(ok({ format: 'listeningMultipleChoice' })).toBe(false);
		expect(ok({ format: 'listeningMultipleChoice', audioText: 'hola' })).toBe(true);
		expect(ok({ reviewedAt: { seconds: 1767225600, nanoseconds: 0 } })).toBe(true); // a Firestore Timestamp
	});
	it('level mapping', () => {
		expect([thetaForCefr('A1'), thetaForCefr('pre-a1'), thetaForCefr('c2'), thetaForCefr('??')]).toEqual([-1.35, -2.2, 2.15, -1.35]);
		expect([-2, -1.2, -0.5, 0, 0.9, 1.5, 2].map(cefrForTheta)).toEqual(['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
	});
	it('a bank without coverage is unavailable; an answered item cannot be answered twice or from another bank', () => {
		const e = new PlacementEngine({ items: banks[0].filter((i) => i.domain !== 'listening'), language: 'es' });
		expect(e.hasMinimumCoverage).toBe(false); // a domain with no reviewed items
		const full = new PlacementEngine({ items: banks[0], language: 'es', initialLevel: 'A1' });
		expect(full.hasMinimumCoverage).toBe(true);
		const it1 = full.nextItem()!;
		full.answer({ item: it1, selectedIndex: it1.correctIndex, responseTimeMs: 1 });
		expect(() => full.answer({ item: it1, selectedIndex: 0, responseTimeMs: 1 })).toThrow();
		expect(() => full.answer({ item: { ...it1, id: 'zzz' }, selectedIndex: 0, responseTimeMs: 1 })).toThrow();
	});
	it('assessment documents: profile merge, one attempt, learner prior', () => {
		const e = new PlacementEngine({ items: banks[0], language: 'es', initialLevel: 'A1' });
		for (let i = 0; i < 6; i++) {
			const it = e.nextItem()!;
			e.answer({ item: it, selectedIndex: it.correctIndex, responseTimeMs: 2500, now: new Date('2026-01-01T00:00:00Z') });
		}
		const r = e.result(new Date('2026-01-01T00:00:00Z'));
		const docs = initialAssessmentDocs(r);
		expect(Object.keys(docs.profile).sort()).toEqual(['bankVersion', 'calibrationSource', 'domains', 'initialAssessmentAt', 'isProvisional', 'language', 'lastCalibratedAt', 'overallConfidence', 'overallLevel', 'overallTheta'].sort());
		expect(docs.profile.calibrationSource).toBe('reviewed_item_bank');
		expect(docs.profile.initialAssessmentAt).toEqual({ $timestamp: '2026-01-01T00:00:00.000Z' });
		expect(Object.keys(docs.profile.domains as object)).toEqual(['vocabulary', 'grammar', 'reading', 'listening']);
		expect((docs.attempt.responses as unknown[]).length).toBe(6);
		expect(docs.attempt.responses).toEqual(expect.arrayContaining([expect.objectContaining({ correct: true, responseTimeMs: 2500 })]));
		expect(normalizedLevel(r)).toMatch(/^(a1|a2|b1|b2|c1|c2)$/);
		const prior = learnerPriorDoc('ES', 'b1');
		expect(prior).toMatchObject({ language: 'es', overallLevel: 'B1', overallTheta: 0.05, overallConfidence: 0, isProvisional: true, calibrationSource: 'learner_selected_start', lastCalibratedAt: { $serverTimestamp: true } });
	});
});
