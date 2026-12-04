// Port of ContentSpeakingBuilder (packages/learning_core/lib/src/speaking/content_speaking_builder.dart), the local half of
// SpeakingFeedbackService, PronunciationNudgeService.score/feedback, ContentSpeakingPracticeService's attempt document, the mastery
// evidence of ContentSpeakingPracticeScreen and AuthBloc._onAuthIncrementSpeakingPracticesCompleted. Pure.
import { textContainsForm } from './deck-optimizer';
import { hasDirectAudioUrl } from './media';
import type { EvidenceInput } from './mastery';
import { getLangCode } from './language';
import { vocabularyMatchesLanguage, type VocabularyItem } from './vocabulary';

export type SpeakingTaskType = 'retell' | 'opinion' | 'rolePlay' | 'repeat' | 'shadow';

export interface SpeakingTask {
	id: string;
	type: SpeakingTaskType;
	/** English title (translate with t). */
	title: string;
	/** The instruction as Flutter words it (also what the coach is told). */
	instruction: string;
	/** The translatable template and values of `instruction`. */
	instructionKey: string;
	instructionParams: Record<string, string>;
	targetVocabulary: string[];
	sourceExcerpt: string | null;
	targetText: string | null;
	audioUrl: string | null;
	audioStart: number | null;
	audioEnd: number | null;
}

export interface SpeakingPlan {
	sourceLessonId: string;
	sourceTitle: string;
	language: string;
	tasks: SpeakingTask[];
	vocabulary: string[];
}

/** The lesson fields the builder reads (a LessonView has them all). */
export interface SpeakingLesson {
	id: string;
	title: string;
	language: string;
	type: string;
	/** The sentences (transcript lines when the lesson has them). */
	chunks: readonly string[];
	starts: readonly number[] | null;
	ends: readonly number[] | null;
	mediaUrl: string | null;
}

export interface SpeakingFeedback {
	summary: string;
	correctedVersion: string;
	corrections: string[];
	vocabularyUsed: string[];
	score: number;
	/** English label of the score (translate with t). */
	scoreLabel: string;
	generatedByAi: boolean;
}

export const isImitative = (t: Pick<SpeakingTask, 'type'>): boolean => t.type === 'repeat' || t.type === 'shadow';

const STOP_WORDS = new Set(['that', 'this', 'with', 'from', 'have', 'were', 'what', 'when', 'where', 'which', 'would', 'there', 'their', 'about', 'your', 'pour', 'avec', 'dans', 'mais', 'como', 'para', 'pero', 'esta', 'este', 'eine', 'und', 'der', 'die', 'das']);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (s: string) => s.split(/\s+/).filter((w) => w !== '');

/** _containsForm: the form as a whole word, any case. */
export function containsForm(text: string, form: string): boolean {
	const clean = form.trim();
	if (clean === '') return false;
	return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(clean)}([^\\p{L}\\p{N}]|$)`, 'iu').test(text);
}

function sourceLines(lesson: SpeakingLesson): string[] {
	const lines = lesson.chunks.map((l) => l.trim()).filter((l) => l !== '');
	return lines.length > 0 ? lines : [lesson.title];
}

function vocabularyOf(lesson: SpeakingLesson, learned: Iterable<VocabularyItem>, lines: string[]): string[] {
	const sourceText = lines.join(' ');
	const lang = lesson.language.toLowerCase();
	const unique: string[] = [];
	const seen = new Set<string>();
	for (const item of learned) {
		if (item.language.toLowerCase() !== lang && !vocabularyMatchesLanguage(item.language, lang)) continue;
		if (!(item.sourceLessonId === lesson.id || (item.sourceLessonId === null && containsForm(sourceText, item.word)))) continue;
		const word = item.word.trim();
		if (word !== '' && !seen.has(word.toLowerCase())) {
			seen.add(word.toLowerCase());
			unique.push(word);
		}
	}
	if (unique.length >= 5) return unique.slice(0, 10);
	const candidates = lines.slice(0, 12).join(' ').split(/[^\p{L}\p{N}'’-]+/u).map((w) => w.trim()).filter((w) => w.length >= 4 && !STOP_WORDS.has(w.toLowerCase()));
	for (const word of candidates) {
		if (!seen.has(word.toLowerCase())) {
			seen.add(word.toLowerCase());
			unique.push(word);
		}
		if (unique.length >= 8) break;
	}
	return unique;
}

function practiceLine(lines: string[], vocabulary: string[], preferredIndex: number): string {
	const suitable = lines.filter((l) => {
		const n = words(l).length;
		return n >= 3 && n <= 18;
	});
	if (suitable.length === 0) return lines[0];
	const contextual = suitable.filter((l) => vocabulary.some((w) => l.toLowerCase().includes(w.toLowerCase())));
	const pool = contextual.length === 0 ? suitable : contextual;
	return pool[Math.min(preferredIndex, pool.length - 1)];
}

function timingFor(lesson: SpeakingLesson, line: string): [number, number] | null {
	if (!lesson.starts || !lesson.ends) return null;
	const i = lesson.chunks.findIndex((c) => c.trim() === line.trim());
	return i >= 0 && i < lesson.starts.length && i < lesson.ends.length ? [lesson.starts[i], lesson.ends[i]] : null;
}

/** ContentSpeakingBuilder.build */
export function buildSpeakingPlan(lesson: SpeakingLesson, learned: Iterable<VocabularyItem> = []): SpeakingPlan {
	const lines = sourceLines(lesson);
	const vocabulary = vocabularyOf(lesson, learned, lines);
	const hint = vocabulary.slice(0, 5).join(', ');
	const excerpt = lines.slice(0, 3).join(' ');
	const repeatLine = practiceLine(lines, vocabulary, 0);
	const shadowLine = practiceLine(lines, vocabulary, 1);
	const repeatTiming = timingFor(lesson, repeatLine);
	const shadowTiming = timingFor(lesson, shadowLine);
	const audioUrl = hasDirectAudioUrl({ type: lesson.type, videoUrl: lesson.mediaUrl }) ? lesson.mediaUrl : null;
	const forms = (line: string) => vocabulary.filter((w) => containsForm(line, w));
	const retellKey = hint === '' ? 'Explain the main events or ideas in your own words.' : 'Explain the main events or ideas. Try to use: {words}.';
	const base = { sourceExcerpt: null, targetText: null, audioUrl: null, audioStart: null, audioEnd: null };
	return {
		sourceLessonId: lesson.id,
		sourceTitle: lesson.title,
		language: lesson.language,
		vocabulary,
		tasks: [
			{
				...base, id: `${lesson.id}_retell`, type: 'retell', title: 'Retell what happened',
				instruction: hint === '' ? retellKey : `Explain the main events or ideas. Try to use: ${hint}.`,
				instructionKey: retellKey, instructionParams: hint === '' ? {} : { words: hint },
				targetVocabulary: vocabulary.slice(0, 5), sourceExcerpt: excerpt
			},
			{
				...base, id: `${lesson.id}_opinion`, type: 'opinion', title: 'Give your opinion',
				instruction: `What did you find interesting, surprising, useful, or questionable about “${lesson.title}”? Explain why.`,
				instructionKey: 'What did you find interesting, surprising, useful, or questionable about “{title}”? Explain why.', instructionParams: { title: lesson.title },
				targetVocabulary: vocabulary.slice(2, 7), sourceExcerpt: excerpt
			},
			{
				...base, id: `${lesson.id}_role_play`, type: 'rolePlay', title: 'Role-play the situation',
				instruction: `Imagine a friend asks you about “${lesson.title}”. Respond naturally, explain the situation, and ask them one related question.`,
				instructionKey: 'Imagine a friend asks you about “{title}”. Respond naturally, explain the situation, and ask them one related question.', instructionParams: { title: lesson.title },
				targetVocabulary: vocabulary.slice(0, 6), sourceExcerpt: excerpt
			},
			{
				...base, id: `${lesson.id}_repeat`, type: 'repeat', title: 'Repeat a key line',
				instruction: 'Listen, then repeat the line clearly at your own pace.', instructionKey: 'Listen, then repeat the line clearly at your own pace.', instructionParams: {},
				targetVocabulary: forms(repeatLine), targetText: repeatLine, audioUrl, audioStart: repeatTiming?.[0] ?? null, audioEnd: repeatTiming?.[1] ?? null
			},
			{
				...base, id: `${lesson.id}_shadow`, type: 'shadow', title: 'Shadow the speaker',
				instruction: 'Listen again, then match the speaker’s rhythm, linking, and emphasis.', instructionKey: 'Listen again, then match the speaker’s rhythm, linking, and emphasis.', instructionParams: {},
				targetVocabulary: forms(shadowLine), targetText: shadowLine, audioUrl, audioStart: shadowTiming?.[0] ?? null, audioEnd: shadowTiming?.[1] ?? null
			}
		]
	};
}

/** The plan of the Today step (singleExercise): only the first task. */
export const singleExercisePlan = (plan: SpeakingPlan): SpeakingPlan => ({ ...plan, tasks: plan.tasks.slice(0, 1) });

// ---- the correction style -----------------------------------------------------------------------------------------

export type CorrectionStyle = 'gentle' | 'moderate' | 'strict' | 'every-mistake';

/** UserModel.correctionStyle as the screen and the server read it ('informal' is the old name of moderate). */
export function normalizeCorrectionStyle(raw: unknown): CorrectionStyle {
	const v = typeof raw === 'string' ? raw.toLowerCase() : '';
	return v === 'strict' || v === 'every-mistake' ? v : v === 'moderate' || v === 'informal' ? 'moderate' : 'gentle';
}

/** _correctionStyleLabel (English; translate with t). */
export const correctionStyleLabel = (style: CorrectionStyle): string => ({ strict: 'Strict', 'every-mistake': 'Every mistake', moderate: 'Moderate', gentle: 'Gentle' })[style];

// ---- feedback ----------------------------------------------------------------------------------------------------------

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The answer for a recording the recognizer returned nothing for. */
export const noSpeechFeedback = (): SpeakingFeedback => ({
	summary: 'No speech was recognized. Try once more in a quieter place.', correctedVersion: '', corrections: [], vocabularyUsed: [], score: 0, scoreLabel: 'Transcript estimate', generatedByAi: false
});

/** SpeakingFeedbackService._localFeedback */
export function localFeedback(task: SpeakingTask, transcript: string): SpeakingFeedback {
	const cleaned = squash(transcript);
	const used = task.targetVocabulary.filter((w) => textContainsForm(cleaned.toLowerCase(), w));
	const fluency = clamp01(words(cleaned).length / (isImitative(task) ? 8 : 30));
	const coverage = task.targetVocabulary.length === 0 ? 0.7 : used.length / task.targetVocabulary.length;
	return {
		summary: used.length === 0 && task.targetVocabulary.length > 0 ? 'Good start. Try again and include one highlighted lesson phrase.' : 'Good speaking practice. You connected your answer to the lesson vocabulary.',
		correctedVersion: cleaned,
		corrections: [],
		vocabularyUsed: used,
		score: clamp01(fluency * 0.6 + coverage * 0.4),
		scoreLabel: 'Transcript estimate',
		generatedByAi: false
	};
}

/** The coach's JSON from the server (web-tools speaking-feedback), checked again on the client. Null when it is not usable (the caller falls back). */
export function parseServerFeedback(data: unknown): SpeakingFeedback | null {
	if (!data || typeof data !== 'object') return null;
	const d = data as Record<string, unknown>;
	if (d.configured === false || typeof d.summary !== 'string' || d.summary.trim() === '') return null;
	const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean) : []);
	return {
		summary: d.summary.trim(),
		correctedVersion: typeof d.correctedVersion === 'string' ? d.correctedVersion.trim() : '',
		corrections: list(d.corrections),
		vocabularyUsed: list(d.vocabularyUsed),
		score: typeof d.score === 'number' && Number.isFinite(d.score) ? clamp01(d.score) : 0.5,
		scoreLabel: 'AI transcript estimate',
		generatedByAi: true
	};
}

/** The body of the web-tools request: what the server needs to build its own prompt (the client sends no prompt text). */
export function feedbackRequest(a: { plan: SpeakingPlan; task: SpeakingTask; transcript: string; style: CorrectionStyle; language: string }): Record<string, unknown> {
	return {
		taskType: a.task.type,
		transcript: squash(a.transcript).slice(0, 2000),
		excerpt: (a.task.sourceExcerpt ?? a.task.targetText ?? '').slice(0, 2000),
		vocabulary: a.task.targetVocabulary.slice(0, 20).map((w) => w.slice(0, 40)),
		style: a.style,
		language: a.language,
		sourceTitle: a.plan.sourceTitle.slice(0, 200)
	};
}

// ---- repeat and shadow: transcript match -----------------------------------------------------------------------------

const trigrams = (s: string): Set<string> => {
	const out = new Set<string>();
	for (let i = 0; i < s.length - 2; i++) out.add(s.slice(i, i + 3));
	return out;
};

/** PronunciationNudgeService.score: trigram Jaccard of the model line and the recognized words. Text similarity, not pronunciation quality. */
export function transcriptMatch(target: string, heard: string): number {
	const strip = (s: string) => s.toLowerCase().trim().replace(/[^\p{L}\p{N}\s]/gu, '');
	const a = strip(target);
	const b = strip(heard);
	if (a === '' || b === '') return 0;
	if (a === b) return 1;
	const ta = trigrams(a);
	const tb = trigrams(b);
	if (ta.size === 0 || tb.size === 0) return a.includes(b) || b.includes(a) ? 0.6 : 0;
	let inter = 0;
	for (const g of ta) if (tb.has(g)) inter++;
	const union = ta.size + tb.size - inter;
	return union === 0 ? 0 : inter / union;
}

/** PronunciationNudgeService.feedback (English; translate with t). */
export function matchFeedback(score: number): string {
	if (score >= 0.9) return 'The speech recognizer matched the model phrase closely.';
	if (score >= 0.75) return 'Most of the model phrase appeared in the transcript.';
	if (score >= 0.55) return 'Some words matched. Try the phrase once more.';
	if (score >= 0.35) return 'The transcript differs from the model phrase. Try a shorter group.';
	return 'The speech recognizer did not catch much of the model phrase. Try again or check your microphone.';
}

/** The feedback of a repeat or shadow task (ContentSpeakingPracticeScreen._evaluate, imitative branch). */
export function imitativeFeedback(task: SpeakingTask, transcript: string, style: CorrectionStyle): SpeakingFeedback {
	const target = task.targetText ?? '';
	const score = transcriptMatch(target, transcript);
	return {
		summary: matchFeedback(score),
		correctedVersion: target,
		corrections: score >= 0.75 ? [] : [style === 'gentle' ? 'Listen once more and copy one short sound group at a time.' : 'Compare your recognized words with the model line and repeat the missing or changed groups.'],
		vocabularyUsed: task.targetVocabulary.filter((w) => textContainsForm(transcript, w)),
		score,
		scoreLabel: 'Transcript match',
		generatedByAi: false
	};
}

// ---- what a finished attempt writes -----------------------------------------------------------------------------------

/** ContentSpeakingPracticeService.saveAttempt: users/{uid}/contentSpeakingAttempts. The audio is never stored. */
export function attemptDoc(a: { plan: SpeakingPlan; task: SpeakingTask; transcript: string; style: CorrectionStyle; feedback: SpeakingFeedback; attemptNumber: number }): Record<string, unknown> {
	return {
		sourceLessonId: a.plan.sourceLessonId,
		sourceTitle: a.plan.sourceTitle,
		language: a.plan.language,
		taskId: a.task.id,
		taskType: a.task.type,
		transcript: a.transcript.trim(),
		targetVocabulary: a.task.targetVocabulary,
		vocabularyUsed: a.feedback.vocabularyUsed,
		correctionStyle: a.style,
		feedbackSummary: a.feedback.summary,
		correctedVersion: a.feedback.correctedVersion,
		corrections: a.feedback.corrections,
		score: a.feedback.score,
		feedbackGeneratedByAi: a.feedback.generatedByAi,
		attemptNumber: a.attemptNumber,
		createdAt: { $serverTimestamp: true }
	};
}

/** ContentSpeakingPracticeScreen._recordMastery: spoken production, .2 for the imitative tasks (transcript similarity) and .55 otherwise. */
export function speakingEvidence(a: { userId: string; plan: SpeakingPlan; task: SpeakingTask; feedback: SpeakingFeedback }): EvidenceInput {
	const imitative = isImitative(a.task);
	const percent = Math.round(a.feedback.score * 100);
	return {
		userId: a.userId,
		language: getLangCode(a.plan.language),
		ability: 'spokenProduction',
		score: a.feedback.score,
		reliability: imitative ? 0.2 : 0.55,
		source: `content_speaking_${a.task.type}`,
		sourceId: a.plan.sourceLessonId,
		description: imitative ? `Transcript match for “${a.plan.sourceTitle}”: ${percent}%` : `${a.task.title} after “${a.plan.sourceTitle}”: ${percent}%`,
		metadata: {
			taskId: a.task.id,
			targetVocabulary: a.task.targetVocabulary,
			vocabularyUsed: a.feedback.vocabularyUsed,
			feedbackMetric: imitative ? 'speech_to_text_transcript_similarity' : a.feedback.generatedByAi ? 'ai_transcript_evaluation' : 'local_transcript_heuristic',
			phoneticAssessment: false
		}
	};
}

export interface SpeakingCounters {
	todaySpeakingPracticesCompleted: number;
	lastSpeakingPracticeDate: Date | null;
}

/** AuthBloc._onAuthIncrementSpeakingPracticesCompleted: one on the same local day, else the count starts again at 1. */
export function nextSpeakingCounters(cur: SpeakingCounters, now: Date): { todaySpeakingPracticesCompleted: number; lastSpeakingPracticeDate: Date } {
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	const last = cur.lastSpeakingPracticeDate;
	const isNewDay = last === null || new Date(last.getFullYear(), last.getMonth(), last.getDate()).getTime() < today;
	return { todaySpeakingPracticesCompleted: isNewDay ? 1 : cur.todaySpeakingPracticesCompleted + 1, lastSpeakingPracticeDate: now };
}
