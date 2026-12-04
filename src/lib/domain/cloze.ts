// Port of reader/controllers/cloze_controller.dart (the build and the answer checks; the state lives in features/reader/cloze.svelte.ts).
// Every random choice goes through `rng`, so tests can fix it.
import { tokenizeText, usesNoSpaces } from './language';

export type Rng = () => number;
export type ChallengeType = 'blank' | 'scramble' | 'fullScramble';

export interface WordBlock {
	id: number;
	text: string;
}

export interface ClozeChallenge {
	type: ChallengeType;
	sentenceIndex: number;
	tokens: string[];
	/** The chips: the blanked words (scramble), every word (fullScramble) or the answer and 3 distractors (blank). */
	options: WordBlock[];
	/** Single blank: the blanked token. */
	blankIndex: number | null;
	/** Scramble: the blanked token indices (never the first or last); fullScramble: every non-punctuation token. */
	blankIndices: number[];
	correctWord: string;
	fullOriginalText: string;
	/** Seconds into the media where the sentence starts, when it has a transcript. */
	startTime: number | null;
	isNoSpaceLang: boolean;
	/** A passive segment is only played and read: no quiz (`isPassiveSegment`). */
	passive: boolean;
	/** The word a smart blank quizzed (`_lastQuizzedWord`), for the "use it in a story" nudge. */
	quizzedWord: string | null;
}

const PUNCTUATION = /^[^\p{L}\p{N}]+$/u;
export const isPunctuation = (token: string): boolean => PUNCTUATION.test(token);

/** `preparePool`: every distinct run of letters in the lesson text, the pool the distractors come from. */
export function preparePool(chunks: readonly string[], language: string): string[] {
	const words = new Set<string>();
	for (const chunk of chunks) {
		for (const t of tokenizeText(chunk, language)) {
			const clean = t.replace(/[^\p{L}]/gu, '').trim();
			if (clean !== '') words.add(clean);
		}
	}
	return [...words];
}

/** Dart `List.shuffle(rng)`: Fisher-Yates from the end. */
export function shuffled<T>(items: readonly T[], rng: Rng): T[] {
	const out = [...items];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

const base = (sentence: string, index: number, tokens: string[], startTime: number | null, isNoSpace: boolean): ClozeChallenge => ({
	type: 'blank',
	sentenceIndex: index,
	tokens,
	options: [],
	blankIndex: null,
	blankIndices: [],
	correctWord: '',
	fullOriginalText: sentence,
	startTime,
	isNoSpaceLang: isNoSpace,
	passive: false,
	quizzedWord: null
});

/** `_calculateWordWeight` without a user or vocabulary (the web reader passes neither): every word longer than 2 letters weighs 10. */
function wordWeight(word: string, isNoSpace: boolean): number {
	const clean = word.toLowerCase().replace(/[^\p{L}]/gu, '');
	if (isNoSpace) return clean === '' ? -100 : 10;
	return clean.length <= 2 ? -100 : 10;
}

function distractors(pool: readonly string[], exclude: string, rng: Rng): string[] {
	const filtered = pool.filter((w) => w.toLowerCase() !== exclude.toLowerCase() && !isPunctuation(w));
	if (filtered.length < 3) return ['...', '..', '.'];
	return shuffled(filtered, rng).slice(0, 3);
}

/**
 * `buildChallenge`: null when no challenge can be made (Flutter returns false). Under 4 tokens, or 40% of the time, the segment is passive;
 * otherwise a full scramble (sentences up to 15 tokens, 30%), a multi-blank scramble (up to 20 tokens) or one smart blank.
 */
export function buildChallenge(sentence: string, index: number, pool: readonly string[], language: string, startTime: number | null, rng: Rng): ClozeChallenge | null {
	const isNoSpace = usesNoSpaces(sentence, language);
	const tokens = tokenizeText(sentence, language).filter((t) => t.trim() !== '');
	if (tokens.length === 0) return null;
	const passive = (): ClozeChallenge => ({ ...base(sentence, index, tokens, startTime, isNoSpace), passive: true });
	if (tokens.length < 4) return passive();
	if (rng() > 0.6) return passive();
	if (tokens.length <= 15 && rng() < 0.3) {
		const content = tokens.map((text, id) => ({ id, text })).filter((b) => !isPunctuation(b.text));
		if (content.length >= 2) {
			return { ...base(sentence, index, tokens, startTime, isNoSpace), type: 'fullScramble', options: shuffled(content, rng), blankIndices: content.map((b) => b.id) };
		}
	}
	if (tokens.length <= 20) {
		const candidates: number[] = [];
		for (let i = 1; i < tokens.length - 1; i++) if (!isPunctuation(tokens[i])) candidates.push(i);
		if (candidates.length < 2) return null;
		const count = Math.min(candidates.length, Math.max(2, tokens.length <= 7 ? 2 : tokens.length <= 11 ? 3 : 4));
		const picked = shuffled(candidates, rng).slice(0, count).sort((a, b) => a - b);
		const options = shuffled(picked.map((at, id) => ({ id, text: tokens[at] })), rng);
		return { ...base(sentence, index, tokens, startTime, isNoSpace), type: 'scramble', options, blankIndices: picked };
	}
	let best = -1;
	let max = -1000;
	for (let i = 0; i < tokens.length; i++) {
		if (isPunctuation(tokens[i])) continue;
		const w = wordWeight(tokens[i], isNoSpace);
		if (w > max) {
			max = w;
			best = i;
		}
	}
	if (best === -1) return null;
	const correct = tokens[best];
	const options = shuffled([correct, ...distractors(pool, correct, rng)].map((text, id) => ({ id, text })), rng);
	return { ...base(sentence, index, tokens, startTime, isNoSpace), blankIndex: best, correctWord: correct, options, quizzedWord: correct };
}

/** `_checkMultiBlank`: the chips in the order they were placed must be the blanked tokens in order (case ignored). */
export function sequenceIsCorrect(challenge: ClozeChallenge, sequence: readonly WordBlock[]): boolean {
	const blanks = challenge.blankIndices;
	if (sequence.length !== blanks.length) return false;
	return blanks.every((at, i) => sequence[i].text.toLowerCase() === challenge.tokens[at].toLowerCase());
}

/** What the feedback bar shows for a wrong answer. */
export const correctAnswerText = (c: ClozeChallenge): string => (c.type === 'blank' ? c.correctWord : c.tokens.join(c.isNoSpaceLang ? '' : ' '));
