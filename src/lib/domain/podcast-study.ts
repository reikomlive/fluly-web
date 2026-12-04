// Port of packages/learning_core/lib/src/podcast/podcast_study_builder.dart (key phrases, vocabulary cloze checks, curated checks),
// AudioDurationResolver.fallbackFor and the check selection of PodcastPracticeButton._updateChecks.
import type { TranscriptLine } from './transcript';

export interface PodcastCheck {
	id: string;
	prompt: string;
	answer: string;
	options: string[];
	start: number;
	end: number | null;
	explanation: string | null;
	/** Human-approved passage-level check: counts as listening comprehension evidence. */
	isCuratedComprehension: boolean;
	/** Pilot check: practice only, never scored. */
	isPracticeOnly: boolean;
}

export interface PodcastKeyPhrase {
	text: string;
	start: number;
	end: number;
}

/** The slice of a podcast lesson the reader needs (LessonView.podcast): raw metadata, validated here. */
export interface PodcastSource {
	approved: unknown;
	practice: unknown;
	/** metadata durationSeconds ?? audioDurationSeconds ?? duration, as stored. */
	duration: unknown;
}

const WORD = /[\p{L}\p{M}][\p{L}\p{M}'’-]*/gu;
const words = (text: string): string[] => text.match(WORD) ?? [];
const clampInt = (n: number): number => Math.min(604800, Math.max(0, Math.round(n)));

/** Dart's num.round() rounds half away from zero; Math.round rounds half up. The values here are never negative. */
function parseSeconds(raw: unknown): number {
	if (typeof raw === 'number') return Number.isFinite(raw) ? clampInt(raw) : 0;
	const value = raw === null || raw === undefined ? '' : String(raw).trim();
	if (value === '') return 0;
	if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(value)) return clampInt(Number(value));
	const parts = value.split(':').map((p) => (/^[+-]?\d+$/.test(p.trim()) ? parseInt(p, 10) : null));
	if (parts.length === 0 || parts.some((p) => p === null)) return 0;
	let seconds = 0;
	for (const p of parts) seconds = seconds * 60 + (p as number);
	return Math.min(604800, Math.max(0, seconds));
}

/** AudioDurationResolver.fallbackFor: the larger of the declared duration and the end of the transcript, in whole seconds. */
export function fallbackDurationSeconds(declared: unknown, transcript: readonly TranscriptLine[]): number {
	const d = parseSeconds(declared);
	let largest = 0;
	for (const line of transcript) if (Number.isFinite(line.end) && line.end > 0 && line.end > largest) largest = line.end;
	const end = transcript.length === 0 ? 0 : Math.round(largest);
	return d > end ? d : end;
}

export function keyPhrases(transcript: readonly TranscriptLine[], limit = 6): PodcastKeyPhrase[] {
	if (limit <= 0) return [];
	const candidates = transcript.filter((line) => {
		const count = words(line.text).length;
		return count >= 5 && count <= 28 && line.end > line.start;
	});
	if (candidates.length === 0) return [];
	const step = candidates.length / limit;
	const chosen: PodcastKeyPhrase[] = [];
	for (let i = 0; i < limit && i < candidates.length; i++) {
		const index = Math.min(candidates.length - 1, Math.max(0, Math.floor(i * step)));
		const line = candidates[index];
		if (chosen.some((c) => c.text === line.text)) continue;
		chosen.push({ text: line.text.trim(), start: line.start, end: line.end });
	}
	return chosen;
}

/** Cloze questions that practise vocabulary recognition from a transcript (not passage-level comprehension). */
export function vocabularyChecks(transcript: readonly TranscriptLine[], limit = 3): PodcastCheck[] {
	const phrases = keyPhrases(transcript, limit + 3);
	const vocabulary = [...new Set(transcript.flatMap((l) => words(l.text)).filter((w) => w.length >= 5).map((w) => w.toLowerCase()))].sort();
	const checks: PodcastCheck[] = [];
	for (const phrase of phrases) {
		const long = words(phrase.text).filter((w) => w.length >= 5);
		if (long.length === 0) continue;
		long.sort((a, b) => b.length - a.length);
		const answer = long[0];
		const distractors = vocabulary.filter((w) => w.toLowerCase() !== answer.toLowerCase()).filter((w) => Math.abs(w.length - answer.length) <= 3).slice(0, 3);
		if (distractors.length < 2) continue;
		const options = [answer, ...distractors.slice(0, 2)].sort();
		checks.push({
			id: `check_${phrase.start.toFixed(2)}`,
			prompt: phrase.text.replace(answer, () => '_____'),
			answer,
			options,
			start: phrase.start,
			end: phrase.end,
			explanation: null,
			isCuratedComprehension: false,
			isPracticeOnly: false
		});
		if (checks.length === limit) break;
	}
	return checks;
}

function hasReviewTimestamp(value: unknown): boolean {
	if (value instanceof Date) return !Number.isNaN(value.getTime());
	if (typeof value === 'object' && value !== null) {
		const v = value as Record<string, unknown>;
		if (typeof v.toDate === 'function') return true;
		if (typeof v.seconds === 'number' || typeof v._seconds === 'number') return true;
		if (typeof v.timestampValue === 'string') return !Number.isNaN(Date.parse(v.timestampValue));
	}
	if (value === null || value === undefined) return false;
	return !Number.isNaN(Date.parse(String(value)));
}

const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

function readChecks(raw: unknown, limit: number, practiceOnly: boolean): PodcastCheck[] {
	if (!Array.isArray(raw) || limit <= 0) return [];
	const checks: PodcastCheck[] = [];
	const seen = new Set<string>();
	for (const item of raw) {
		if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
		const data = item as Record<string, unknown>;
		if (data.reviewStatus !== (practiceOnly ? 'practiceOnly' : 'approvedHuman')) continue;
		if (!practiceOnly && (text(data.reviewerId) === '' || !hasReviewTimestamp(data.reviewedAt))) continue;
		const id = text(data.id);
		const prompt = text(data.prompt);
		const answer = text(data.answer);
		const start = typeof data.start === 'number' ? data.start : null;
		const end = typeof data.end === 'number' ? data.end : null;
		const rawOptions = data.options;
		if (!Array.isArray(rawOptions) || rawOptions.some((o) => typeof o !== 'string')) continue;
		const options = (rawOptions as string[]).map((o) => o.trim());
		const normalized = new Set(options.map((o) => o.toLowerCase()));
		if (
			id === '' || prompt === '' || prompt.length > 300 || answer === '' ||
			start === null || !Number.isFinite(start) || start < 0 ||
			(data.end !== null && data.end !== undefined && end === null) ||
			(end !== null && (!Number.isFinite(end) || end <= start || end - start > 90)) ||
			(practiceOnly && end === null) ||
			options.length < 3 || normalized.size !== options.length || options.some((o) => o === '') ||
			!normalized.has(answer.toLowerCase()) || seen.has(id)
		) continue;
		seen.add(id);
		checks.push({
			id,
			prompt,
			answer: options.find((o) => o.toLowerCase() === answer.toLowerCase()) as string,
			options,
			start,
			end,
			explanation: data.explanation === null || data.explanation === undefined ? null : text(data.explanation),
			isCuratedComprehension: !practiceOnly,
			isPracticeOnly: practiceOnly
		});
		if (checks.length >= limit) break;
	}
	return checks;
}

/** Editorially authored checks that a human approved (reviewer and review time present): the only ones that count as listening evidence. */
export const approvedComprehensionChecks = (raw: unknown, limit = 5): PodcastCheck[] => readChecks(raw, limit, false);
/** Pilot checks marked practiceOnly (they need an end): shown, never scored. */
export const unscoredComprehensionChecks = (raw: unknown, limit = 5): PodcastCheck[] => readChecks(raw, limit, true);

/** PodcastPracticeButton._updateChecks: approved, else pilot, else transcript vocabulary; each kept only when it fits the episode. */
export function selectChecks(source: PodcastSource, transcript: readonly TranscriptLine[]): PodcastCheck[] {
	const episodeEnd = fallbackDurationSeconds(source.duration, transcript);
	const fits = (c: PodcastCheck) => episodeEnd <= 0 || (c.start < episodeEnd && (c.end ?? c.start) <= episodeEnd);
	const approved = approvedComprehensionChecks(source.approved).filter(fits);
	if (approved.length > 0) return approved;
	const pilot = unscoredComprehensionChecks(source.practice).filter(fits);
	if (pilot.length > 0) return pilot;
	return vocabularyChecks(transcript).filter(fits);
}

/** The clip the dialog plays: [start, end], else 20 s from the start, never past the known episode end. */
export function clipRange(check: Pick<PodcastCheck, 'start' | 'end'>, episodeEnd: number): { start: number; end: number } {
	const end = check.end ?? Math.min(check.start + 20, episodeEnd > 0 ? episodeEnd : check.start + 20);
	return { start: check.start, end };
}

/** The mastery evidence of one answered check (null for pilot checks: practice only). Fields as PodcastPracticeButton writes them. */
export function evidenceFor(check: PodcastCheck, correct: boolean, lesson: { id: string; title: string }, userId: string, language: string) {
	if (check.isPracticeOnly) return null;
	const curated = check.isCuratedComprehension;
	return {
		userId,
		language,
		ability: curated ? ('listeningComprehension' as const) : ('recognitionVocabulary' as const),
		score: correct ? 1 : 0,
		reliability: curated ? 0.6 : 0.35,
		source: curated ? 'reviewed_podcast_listening' : 'podcast_vocabulary_check',
		sourceId: lesson.id,
		taskId: check.id,
		attemptId: check.id,
		description: lesson.title
	};
}

/** The button and dialog title: curated and pilot checks listen; transcript checks are vocabulary. */
export const practiceLabel = (check: Pick<PodcastCheck, 'isCuratedComprehension' | 'isPracticeOnly'>): 'Listen and understand' | 'Vocabulary' =>
	check.isCuratedComprehension || check.isPracticeOnly ? 'Listen and understand' : 'Vocabulary';
