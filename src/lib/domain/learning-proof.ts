// Port of LearningProof (packages/shared_ui/lib/services/placement/learning_proof.dart): the learner's first assessment compared with the latest
// one on the same item bank, from users/{uid}/placementProfiles/{code}/attempts.
import { PLACEMENT_DOMAINS, type PlacementDomain } from './placement';

type Raw = Record<string, unknown>;
export interface AssessedSkill {
	level: string;
	theta: number;
}
export interface LearningProof {
	baselineLevel: string;
	latestLevel: string;
	baselineAt: Date;
	latestAt: Date;
	thetaGain: number;
	attempts: number;
	baselineSkills: Partial<Record<PlacementDomain, AssessedSkill>>;
	latestSkills: Partial<Record<PlacementDomain, AssessedSkill>>;
	latestOnBaselineBankAt: Date | null;
	mostRecentLevel: string | null;
	isProvisional: boolean;
}

export const RETAKE_AFTER_DAYS = 30;
const DAY = 86_400_000;
const when = (a: Raw): Date | null => {
	const v = a.completedAt;
	if (v && typeof v === 'object' && typeof (v as { seconds?: unknown }).seconds === 'number') return new Date((v as { seconds: number }).seconds * 1000);
	return v instanceof Date ? v : null;
};
const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v !== '';

function skills(raw: unknown): Partial<Record<PlacementDomain, AssessedSkill>> {
	const out: Partial<Record<PlacementDomain, AssessedSkill>> = {};
	if (!raw || typeof raw !== 'object') return out;
	for (const d of PLACEMENT_DOMAINS) {
		const data = (raw as Raw)[d];
		if (!data || typeof data !== 'object') continue;
		const { level, theta } = data as Raw;
		if (nonEmpty(level) && typeof theta === 'number' && Number.isFinite(theta)) out[d] = { level, theta };
	}
	return out;
}

export function proofFromAttempts(attempts: Raw[]): LearningProof | null {
	const usable = attempts.filter((a) => when(a) !== null && nonEmpty(a.bankVersion) && nonEmpty(a.overallLevel)).sort((a, b) => when(a)!.getTime() - when(b)!.getTime());
	if (usable.length === 0) return null;
	const baseline = usable[0];
	const mostRecent = usable[usable.length - 1];
	const comparable = usable.filter((a) => a.bankVersion === baseline.bankVersion);
	const latest = comparable[comparable.length - 1];
	const sameBank = mostRecent.bankVersion === baseline.bankVersion;
	return {
		baselineLevel: String(baseline.overallLevel ?? ''),
		latestLevel: String(latest.overallLevel ?? ''),
		baselineAt: when(baseline)!,
		latestAt: when(mostRecent)!,
		latestOnBaselineBankAt: when(latest),
		thetaGain: (typeof latest.overallTheta === 'number' ? latest.overallTheta : 0) - (typeof baseline.overallTheta === 'number' ? baseline.overallTheta : 0),
		attempts: comparable.length,
		baselineSkills: skills(baseline.domains),
		latestSkills: skills(mostRecent.domains),
		mostRecentLevel: sameBank ? null : (mostRecent.overallLevel as string),
		isProvisional: mostRecent.isProvisional === true
	};
}

export const displayedLevel = (p: LearningProof): string => p.mostRecentLevel ?? p.latestLevel;
/** The skill with the lowest theta of the latest assessment (the first one wins a tie). */
export function weakestSkill(p: LearningProof): PlacementDomain | null {
	let weakest: PlacementDomain | null = null;
	for (const d of PLACEMENT_DOMAINS) {
		const s = p.latestSkills[d];
		if (s && (weakest === null || s.theta < p.latestSkills[weakest]!.theta)) weakest = d;
	}
	return weakest;
}
export const daysBetween = (p: LearningProof): number => Math.trunc(((p.latestOnBaselineBankAt ?? p.latestAt).getTime() - p.baselineAt.getTime()) / DAY);
export const retakeDue = (p: LearningProof, now: Date): boolean => now.getTime() - p.latestAt.getTime() >= RETAKE_AFTER_DAYS * DAY;
