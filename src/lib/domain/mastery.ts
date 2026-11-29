// Port of MasteryService.record (users/{uid}/masteryEvidence/{sha1}) and PlacementProfileService.recalibrateFromEvidence.
import { PLACEMENT_DOMAINS, cefrForTheta, confidenceOf, estimateMap, type PlacementAbilityEstimate, type PlacementDomain } from './placement';

export type MasteryAbility =
	| 'listeningComprehension' | 'readingComprehension' | 'recognitionVocabulary' | 'recallVocabulary'
	| 'pronunciation' | 'spokenProduction' | 'grammarPatterns' | 'communicativeTasks';

type Raw = Record<string, unknown>;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export interface EvidenceInput {
	userId: string;
	language: string;
	ability: MasteryAbility;
	score: number;
	reliability: number;
	source: string;
	sourceId: string;
	description: string;
	taskId?: string | null;
	attemptId?: string | null;
	metadata?: Raw;
	occurredAt?: Date;
}

export interface Evidence {
	id: string;
	userId: string;
	language: string;
	ability: MasteryAbility;
	score: number;
	reliability: number;
	occurredAt: Date;
	source: string;
	sourceId: string;
	description: string;
	taskId: string | null;
	metadata: Raw;
}

export async function sha1Hex(text: string): Promise<string> {
	const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
	return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The evidence record: its id is sha1('source|sourceId|ability|attempt'), so repeating the same attempt rewrites the same document. */
export async function buildEvidence(i: EvidenceInput): Promise<Evidence> {
	const occurredAt = i.occurredAt ?? new Date();
	// Dart: microsecondsSinceEpoch (the web has milliseconds; the id only has to be unique per attempt)
	const attempt = i.attemptId ?? String(occurredAt.getTime() * 1000);
	return {
		id: await sha1Hex(`${i.source}|${i.sourceId}|${i.ability}|${attempt}`),
		userId: i.userId,
		language: i.language.toLowerCase(),
		ability: i.ability,
		score: clamp(i.score, 0, 1),
		reliability: clamp(i.reliability, 0, 1),
		occurredAt,
		source: i.source,
		sourceId: i.sourceId,
		description: i.description,
		taskId: i.taskId ?? null,
		metadata: i.metadata ?? {}
	};
}

/** MasteryEvidence.toMap, with the Timestamp as a placeholder. */
export const evidenceToMap = (e: Evidence): Raw => ({
	userId: e.userId, language: e.language, ability: e.ability, score: clamp(e.score, 0, 1), reliability: clamp(e.reliability, 0, 1),
	occurredAt: { $timestamp: e.occurredAt.toISOString() }, source: e.source, sourceId: e.sourceId, description: e.description, taskId: e.taskId, metadata: e.metadata
});

const DOMAIN_OF: Partial<Record<MasteryAbility, PlacementDomain>> = {
	recognitionVocabulary: 'vocabulary', recallVocabulary: 'vocabulary', grammarPatterns: 'grammar', readingComprehension: 'reading', listeningComprehension: 'listening'
};

/** Whether the evidence moves the placement estimates at all (recalibrateFromEvidence's early returns). */
export function recalibrates(e: Evidence): boolean {
	if (e.source === 'reviewed_placement_bank' || e.source === 'reading_completion' || e.source === 'podcast_comprehension') return false;
	if (e.metadata.countsTowardMastery === false) return false;
	return DOMAIN_OF[e.ability] !== undefined && e.userId.trim() !== '';
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The merge written to placementProfiles/{language} for one piece of evidence, given the stored document (null when there is none). */
export function recalibrationUpdate(existing: Raw | null, e: Evidence): Raw | null {
	const domain = DOMAIN_OF[e.ability];
	if (!domain || !recalibrates(e)) return null;
	const data = existing ?? {};
	const domains: Raw = data.domains && typeof data.domains === 'object' ? { ...(data.domains as Raw) } : {};
	const old = domains[domain] && typeof domains[domain] === 'object' ? (domains[domain] as Raw) : {};
	const oldTheta = num(old.theta) ?? -1.35;
	const oldInformation = num(old.information) ?? 0.7;
	const evidenceTheta = (clamp(e.score, 0, 1) - 0.5) * 4;
	const added = 0.08 + clamp(e.reliability, 0.05, 1) * 0.42;
	const information = oldInformation + added;
	const theta = (oldTheta * oldInformation + evidenceTheta * added) / information;
	const est: PlacementAbilityEstimate = { domain, theta: clamp(theta, -3, 3), standardError: 1 / Math.sqrt(information), responses: Math.trunc(num(old.responses) ?? 0) + 1 };
	domains[domain] = { ...estimateMap(est), information, lastEvidenceSource: e.source, lastEvidenceAt: { $timestamp: e.occurredAt.toISOString() } };
	const thetas = PLACEMENT_DOMAINS.map((d) => (domains[d] && typeof domains[d] === 'object' ? (num((domains[d] as Raw).theta) ?? -1.35) : -1.35));
	const confs = PLACEMENT_DOMAINS.map((d) => (domains[d] && typeof domains[d] === 'object' ? (num((domains[d] as Raw).confidence) ?? 0) : 0));
	const overallTheta = thetas.reduce((a, b) => a + b, 0) / thetas.length;
	const overallConfidence = confs.reduce((a, b) => a + b, 0) / confs.length;
	void confidenceOf;
	return {
		language: e.language.toLowerCase(),
		domains,
		overallTheta,
		overallLevel: cefrForTheta(overallTheta),
		overallConfidence,
		isProvisional: overallConfidence < 0.6,
		lastCalibratedAt: { $serverTimestamp: true },
		calibrationSource: 'real_usage'
	};
}

/** MasteryService.recordReadingCompletion */
export const readingCompletionEvidence = (a: { userId: string; language: string; lessonId: string; title: string; difficulty: string; content: string }): EvidenceInput => ({
	userId: a.userId, language: a.language, ability: 'readingComprehension', score: 0.18, reliability: 0.05, source: 'reading_completion', sourceId: a.lessonId,
	description: `Read “${a.title}” (comprehension not checked)`, taskId: null,
	metadata: { difficulty: a.difficulty, wordCount: a.content.split(/\s+/).length, evidenceKind: 'content_exposure', countsTowardMastery: false }
});

/** QuizScreen._recordQuizMastery: the three evidence records of a finished sentence quiz. */
export function quizEvidence(a: { userId: string; language: string; levelId: string | null; correct: number; total: number; targetToNative: number; now?: Date }): EvidenceInput[] {
	const accuracy = a.total === 0 ? 0 : a.correct / a.total;
	const sourceId = a.levelId ?? `daily_${(a.now ?? new Date()).getTime()}`;
	const out: EvidenceInput[] = [
		{ userId: a.userId, language: a.language, ability: 'grammarPatterns', score: accuracy, reliability: 0.8, source: 'sentence_quiz', sourceId, description: `Built sentences with ${Math.round(accuracy * 100)}% accuracy`, taskId: 'build_basic_sentences', metadata: { correct: a.correct, total: a.total, levelId: a.levelId } },
		{ userId: a.userId, language: a.language, ability: 'communicativeTasks', score: accuracy, reliability: 0.65, source: 'sentence_quiz', sourceId, description: 'Completed a sentence-building communication task', taskId: (a.levelId ?? '').toLowerCase().startsWith('a1') ? 'complete_a1_communicative_task' : null }
	];
	if (a.targetToNative > 0) out.push({ userId: a.userId, language: a.language, ability: 'readingComprehension', score: accuracy, reliability: 0.65, source: 'sentence_quiz', sourceId, description: 'Interpreted written sentences in a quiz', taskId: 'read_short_text', metadata: { readingQuestions: a.targetToNative } });
	return out;
}
