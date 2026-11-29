import { PLACEMENT_DOMAINS, PlacementEngine, confidenceOf, cefrForTheta, correctAnswers, lowerTheta, normalizedLevel, overallConfidence, overallLevel, overallTheta, parsePlacementItem, upperTheta, type PlacementAbilityEstimate, type PlacementItem } from '../../src/lib/domain/placement';

export interface Scenario { bank: number; level: string; policy: string; seed: number }
export interface Data { banks: Array<Array<Record<string, unknown>>>; scenarios: Scenario[] }

const est = (e: PlacementAbilityEstimate) => ({
	theta: e.theta, se: e.standardError, n: e.responses, conf: confidenceOf(e), lvl: cefrForTheta(e.theta),
	lo: cefrForTheta(lowerTheta(e)), hi: cefrForTheta(upperTheta(e)), lt: lowerTheta(e), ut: upperTheta(e)
});

/** The same walk as the Dart golden test (a 31-bit LCG that is exact in doubles). */
export function runScenario(banks: PlacementItem[][], s: Scenario) {
	let seed = s.seed;
	const rnd = () => {
		seed = (seed * 48271) % 2147483647;
		return seed / 2147483647;
	};
	const engine = new PlacementEngine({ items: banks[s.bank], language: 'es', initialLevel: s.level });
	const steps: unknown[] = [];
	let n = 0;
	const cov = engine.hasMinimumCoverage;
	for (let guard = 0; guard < 50; guard++) {
		const it = engine.nextItem();
		if (!it) break;
		let pick: number;
		switch (s.policy) {
			case 'correct': pick = it.correctIndex; break;
			case 'wrong': pick = (it.correctIndex + 1) % it.options.length; break;
			case 'alternate': pick = n % 2 === 0 ? it.correctIndex : (it.correctIndex + 2) % it.options.length; break;
			case 'mostly-correct': pick = rnd() < 0.8 ? it.correctIndex : (it.correctIndex + 1) % it.options.length; break;
			default: pick = Math.floor(rnd() * it.options.length);
		}
		engine.answer({ item: it, selectedIndex: pick, responseTimeMs: 3000, now: new Date('2026-01-01T00:00:00Z') });
		steps.push({ id: it.id, pick, stop: engine.shouldStop, theta: PLACEMENT_DOMAINS.map((d) => engine.estimateFor(d).theta) });
		n++;
	}
	const r = engine.result(new Date('2026-01-01T00:00:00Z'));
	return {
		cov, approved: engine.approvedItemCount, steps,
		result: { level: overallLevel(r), norm: normalizedLevel(r), theta: overallTheta(r), conf: overallConfidence(r), prov: r.isProvisional, bv: r.bankVersion, correct: correctAnswers(r), total: r.responses.length, est: PLACEMENT_DOMAINS.map((d) => est(r.estimates[d])) }
	};
}

export const parseBanks = (d: Data): PlacementItem[][] => d.banks.map((b) => b.map((m) => parsePlacementItem(String(m.id), 'es', m)));
