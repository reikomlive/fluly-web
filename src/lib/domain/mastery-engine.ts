// Port of MasteryEngine (packages/learning_core/lib/src/mastery/mastery_engine.dart): the learner's ability profile and can-do statements from the
// evidence records, verified against the real Dart code (tests/unit/fixtures/mastery-golden.json). Sorting ties are avoided by the callers' data.
import type { Evidence, MasteryAbility } from './mastery';

export const ABILITIES: readonly MasteryAbility[] = ['listeningComprehension', 'readingComprehension', 'recognitionVocabulary', 'recallVocabulary', 'pronunciation', 'spokenProduction', 'grammarPatterns', 'communicativeTasks'];
export const ABILITY_LABEL: Record<MasteryAbility, string> = {
	listeningComprehension: 'Listening comprehension', readingComprehension: 'Reading comprehension', recognitionVocabulary: 'Recognition vocabulary', recallVocabulary: 'Recall vocabulary',
	pronunciation: 'Pronunciation', spokenProduction: 'Spoken production', grammarPatterns: 'Grammar patterns', communicativeTasks: 'Communicative tasks'
};

const PRIOR_SCORE = 0.18;
const PRIOR_WEIGHT = 1.25;
const DAY = 86_400_000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export interface AbilityMastery {
	ability: MasteryAbility;
	score: number;
	confidence: number;
	evidenceCount: number;
	cefrLevel: string;
	latestEvidenceAt: Date | null;
}
export interface CanDo {
	taskId: string;
	statement: string;
	cefrLevel: string;
	ability: MasteryAbility;
	achieved: boolean;
	progress: number;
	evidenceCount: number;
}
export interface MasteryProfile {
	language: string;
	abilities: Record<MasteryAbility, AbilityMastery>;
	canDo: CanDo[];
	recentEvidence: Evidence[];
	achieved: CanDo[];
	next: CanDo[];
}
export interface VocabLike {
	language: string;
	status: number;
	lastReviewed: Date;
}

function counts(e: Evidence): boolean {
	if (e.metadata.countsTowardMastery === false) return false;
	// older versions saved fixed completion scores and ASR text similarity as skill assessments: those records stay out of the estimates
	if (e.source === 'reading_completion' || e.source === 'podcast_comprehension') return false;
	if (e.ability === 'pronunciation' && (e.source === 'reader_pronunciation' || e.source === 'content_speaking_repeat' || e.source === 'content_speaking_shadow')) return false;
	return true;
}

export function cefrLevelFor(score: number, confidence: number): string {
	if (confidence < 0.2) return 'Building evidence';
	if (score < 0.3) return 'Pre-A1';
	if (score < 0.43) return 'A1';
	if (score < 0.56) return 'A2';
	if (score < 0.69) return 'B1';
	if (score < 0.8) return 'B2';
	if (score < 0.9) return 'C1';
	return 'C2';
}

/** [score, confidence, evidenceWeight]; at most the first 100 records (the list is newest first). */
function weighted(evidence: Evidence[], now: Date): [number, number, number] {
	let weightedScore = PRIOR_SCORE * PRIOR_WEIGHT;
	let total = PRIOR_WEIGHT;
	for (const item of evidence.slice(0, 100)) {
		const ageDays = Math.max(0, Math.trunc((now.getTime() - item.occurredAt.getTime()) / DAY));
		const recency = Math.pow(0.5, ageDays / 90);
		const weight = clamp(item.reliability, 0.05, 1) * recency;
		weightedScore += clamp(item.score, 0, 1) * weight;
		total += weight;
	}
	const evidenceWeight = Math.max(0, total - PRIOR_WEIGHT);
	return [weightedScore / total, 1 - Math.exp(-evidenceWeight / 4), evidenceWeight];
}

const RECOGNITION = [0.1, 0.38, 0.54, 0.68, 0.82, 0.94];
const RECALL = [0, 0.16, 0.34, 0.53, 0.72, 0.9];

function abilityMastery(ability: MasteryAbility, evidence: Evidence[], vocabulary: VocabLike[], now: Date): AbilityMastery {
	const relevant = evidence.filter((e) => e.ability === ability);
	let [score, confidence, weight] = weighted(relevant, now);
	let evidenceCount = relevant.length;
	let latest: Date | null = relevant.length === 0 ? null : relevant.map((e) => e.occurredAt).reduce((a, b) => (a.getTime() > b.getTime() ? a : b));
	if (ability === 'recognitionVocabulary' || ability === 'recallVocabulary') {
		const known = vocabulary.filter((v) => v.status > 0);
		if (known.length > 0) {
			const table = ability === 'recognitionVocabulary' ? RECOGNITION : RECALL;
			const vocabularyScore = known.reduce((t, v) => t + table[clamp(v.status, 0, 5)], 0) / known.length;
			const vocabularyWeight = Math.min(5, 0.5 + Math.log(known.length + 1));
			score = (score * weight + vocabularyScore * vocabularyWeight) / (weight + vocabularyWeight);
			weight += vocabularyWeight;
			confidence = 1 - Math.exp(-weight / 4);
			evidenceCount += known.length;
			latest = known.map((v) => v.lastReviewed).reduce((a, b) => (a.getTime() > b.getTime() ? a : b));
		}
	}
	return { ability, score: clamp(score, 0, 1), confidence: clamp(confidence, 0, 1), evidenceCount, cefrLevel: cefrLevelFor(score, confidence), latestEvidenceAt: latest };
}

interface Spec {
	taskId: string;
	statement: string;
	cefrLevel: string;
	ability: MasteryAbility;
	minimumScore: number;
	minimumConfidence: number;
	minimumEvidence: number;
	requiresTaskEvidence?: boolean;
}
const s = (taskId: string, statement: string, cefrLevel: string, ability: MasteryAbility, minimumScore: number, minimumConfidence: number, minimumEvidence: number, requiresTaskEvidence = true): Spec => ({ taskId, statement, cefrLevel, ability, minimumScore, minimumConfidence, minimumEvidence, requiresTaskEvidence });
export const CAN_DO_SPECS: Spec[] = [
	s('recognize_everyday_words', 'You can recognize common words and everyday expressions.', 'A1', 'recognitionVocabulary', 0.38, 0.35, 25, false),
	s('recall_everyday_words', 'You can recall familiar words without seeing the translation.', 'A2', 'recallVocabulary', 0.5, 0.45, 35, false),
	s('read_short_text', 'You can understand the main idea of a short, familiar text.', 'A1', 'readingComprehension', 0.55, 0.35, 3),
	s('read_connected_text', 'You can follow connected text about familiar topics.', 'B1', 'readingComprehension', 0.68, 0.5, 4),
	s('listen_normal_speed', 'You can understand short spoken passages at normal speed.', 'A2', 'listeningComprehension', 0.68, 0.45, 4),
	s('understand_introductions_normal_speed', 'You can understand introductions at normal speed.', 'A1', 'listeningComprehension', 0.65, 0.4, 3),
	s('pronounce_familiar_phrases', 'You can pronounce familiar words and phrases clearly enough to be understood.', 'A1', 'pronunciation', 0.7, 0.45, 5),
	s('participate_live_conversation', 'You can take part in a short conversation on familiar topics.', 'A2', 'spokenProduction', 0.58, 0.45, 4),
	s('build_basic_sentences', 'You can build basic sentences with familiar grammar patterns.', 'A2', 'grammarPatterns', 0.65, 0.45, 4),
	s('complete_a1_communicative_task', 'You can complete familiar A1 communication tasks independently.', 'A1', 'communicativeTasks', 0.68, 0.5, 3)
];

/** MasteryEngine.build. `evidence` may be in any order for the engine's first step; the profile sorts what it needs. */
export function buildMasteryProfile(a: { language: string; evidence: Evidence[]; vocabulary?: VocabLike[]; now?: Date }): MasteryProfile {
	const now = a.now ?? new Date();
	const lang = a.language.toLowerCase();
	// the caller passes the records newest first (MasteryService.watchEvidence sorts them); the first 100 per ability count
	const languageEvidence = a.evidence.filter((e) => e.language.toLowerCase() === lang && counts(e));
	const vocab = (a.vocabulary ?? []).filter((v) => v.language.toLowerCase() === lang);
	const abilities = Object.fromEntries(ABILITIES.map((ab) => [ab, abilityMastery(ab, languageEvidence, vocab, now)])) as Record<MasteryAbility, AbilityMastery>;
	const canDo = CAN_DO_SPECS.map((spec): CanDo => {
		const ability = abilities[spec.ability];
		const task = languageEvidence.filter((e) => e.taskId === spec.taskId);
		const evidenceCount = spec.requiresTaskEvidence ? task.length : ability.evidenceCount;
		const w = task.length === 0 ? null : weighted(task, now);
		const taskScore = w ? w[0] : ability.score;
		const taskConfidence = w ? w[1] : ability.confidence;
		const progress = Math.min(1, Math.min(taskScore / spec.minimumScore, Math.min(taskConfidence / spec.minimumConfidence, evidenceCount / spec.minimumEvidence)));
		return { taskId: spec.taskId, statement: spec.statement, cefrLevel: spec.cefrLevel, ability: spec.ability, achieved: progress >= 0.999, progress: clamp(progress, 0, 1), evidenceCount };
	}).sort((x, y) => (x.achieved !== y.achieved ? (x.achieved ? -1 : 1) : y.progress - x.progress));
	const recent = [...languageEvidence].sort((x, y) => y.occurredAt.getTime() - x.occurredAt.getTime());
	return { language: a.language, abilities, canDo, recentEvidence: recent.slice(0, 12), achieved: canDo.filter((c) => c.achieved), next: canDo.filter((c) => !c.achieved) };
}

const isAbility = (v: unknown): v is MasteryAbility => ABILITIES.includes(v as MasteryAbility);
/** MasteryEvidence.fromMap (Timestamps arrive as {seconds}), newest first as watchEvidence sorts them. */
export function evidenceFromDocs(docs: Array<{ id: string; data: Record<string, unknown> }>, now = new Date()): Evidence[] {
	const clamp01 = (n: unknown, d: number) => clamp(typeof n === 'number' ? n : d, 0, 1);
	return docs
		.map(({ id, data: m }) => {
			const raw = m.occurredAt;
			const occurredAt = raw && typeof raw === 'object' && typeof (raw as { seconds?: unknown }).seconds === 'number' ? new Date((raw as { seconds: number }).seconds * 1000) : raw ? new Date(String(raw)) : now;
			return {
				id, userId: String(m.userId ?? ''), language: String(m.language ?? ''), ability: isAbility(m.ability) ? m.ability : ('communicativeTasks' as MasteryAbility),
				score: clamp01(m.score, 0), reliability: clamp01(m.reliability, 0.5), occurredAt: Number.isNaN(occurredAt.getTime()) ? now : occurredAt, source: String(m.source ?? ''), sourceId: String(m.sourceId ?? ''),
				description: String(m.description ?? ''), taskId: m.taskId == null ? null : String(m.taskId), metadata: m.metadata && typeof m.metadata === 'object' ? (m.metadata as Record<string, unknown>) : {}
			};
		})
		.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
}
