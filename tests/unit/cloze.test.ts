import { describe, expect, it } from 'vitest';
import { buildChallenge, correctAnswerText, isPunctuation, preparePool, sequenceIsCorrect, shuffled } from '../../src/lib/domain/cloze';

/** An rng that answers from a list, then repeats the last value. */
const seq = (...v: number[]): (() => number) => {
	let i = 0;
	return () => v[Math.min(i++, v.length - 1)];
};
const POOL = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
const build = (sentence: string, rng: () => number, startTime: number | null = null, pool = POOL) => buildChallenge(sentence, 4, pool, 'en', startTime, rng);

describe('cloze: building a challenge (ClozeController.buildChallenge)', () => {
	it('nothing to build from an empty sentence', () => {
		expect(build('   ', seq(0))).toBeNull();
	});

	it('under four tokens it is passive, with the start time kept', () => {
		const c = build('Hello big world', seq(0), 12.5)!;
		expect(c).toMatchObject({ passive: true, type: 'blank', startTime: 12.5, fullOriginalText: 'Hello big world', sentenceIndex: 4 });
		expect(c.tokens).toEqual(['Hello', 'big', 'world']);
	});

	it('above 0.6 the segment is passive (40%), at or below it is a quiz', () => {
		expect(build('One two three four five six', seq(0.61))!.passive).toBe(true);
		expect(build('One two three four five six', seq(0.6, 0.9))!.passive).toBe(false);
	});

	it('a full scramble (30%, up to 15 tokens): every word is a chip whose id is its token index, punctuation stays', () => {
		const c = build('Hello, big world today.', seq(0.1, 0.1))!;
		expect(c.type).toBe('fullScramble');
		expect(c.tokens).toEqual(['Hello', ',', 'big', 'world', 'today', '.']);
		expect(c.blankIndices).toEqual([0, 2, 3, 4]);
		expect(c.options.map((o) => o.id).sort()).toEqual([0, 2, 3, 4]);
		expect(c.options.every((o) => c.tokens[o.id] === o.text)).toBe(true);
	});

	it('a multi-blank scramble: 2 blanks up to 7 tokens, 3 up to 11, 4 above; never the first or last token, never punctuation', () => {
		const six = build('The old cat sat down quietly', seq(0.5, 0.9))!;
		expect(six.type).toBe('scramble');
		expect(six.blankIndices).toHaveLength(2);
		const ten = build('The old cat sat down on the warm soft mat', seq(0.5, 0.9))!;
		expect(ten.blankIndices).toHaveLength(3);
		const twelve = build('The old cat sat down on the warm soft mat by the door', seq(0.5, 0.9))!;
		expect(twelve.blankIndices).toHaveLength(4);
		for (const c of [six, ten, twelve]) {
			expect(c.blankIndices).toEqual([...c.blankIndices].sort((a, b) => a - b));
			expect(c.blankIndices.every((i) => i > 0 && i < c.tokens.length - 1 && !isPunctuation(c.tokens[i]))).toBe(true);
			expect(c.options.map((o) => o.text).sort()).toEqual(c.blankIndices.map((i) => c.tokens[i]).sort());
		}
	});

	it('a multi-blank needs two middle words, else no challenge', () => {
		expect(build('Go ! ? ... stop', seq(0.5, 0.9))).toBeNull();
	});

	it('above 20 tokens one smart blank: the first word longer than 2 letters, with its 3 distractors from the lesson words', () => {
		const sentence = 'a an to ' + Array.from({ length: 20 }, (_, i) => `word${i}`).join(' ');
		const c = build(sentence, seq(0.5, 0.9))!;
		expect(c.type).toBe('blank');
		expect(c.blankIndex).toBe(3);
		expect(c.correctWord).toBe('word0');
		expect(c.quizzedWord).toBe('word0');
		expect(c.options).toHaveLength(4);
		expect(c.options.map((o) => o.text)).toContain('word0');
		const others = c.options.map((o) => o.text).filter((x) => x !== 'word0');
		expect(others.every((w) => POOL.includes(w))).toBe(true);
		expect(new Set(c.options.map((o) => o.id)).size).toBe(4);
	});

	it('a pool of fewer than 3 other words gives the fixed distractors', () => {
		const sentence = Array.from({ length: 22 }, (_, i) => `wor${i}`).join(' ');
		const c = build(sentence, seq(0.5, 0.9), null, ['wor0', 'only'])!;
		expect(c.options.map((o) => o.text).sort()).toEqual(['.', '..', '...', 'wor0']);
	});

	it('languages written without spaces tokenise per character and join without spaces', () => {
		const c = buildChallenge('我喜欢学习中文', 0, [], 'zh', null, seq(0.5, 0.9))!;
		expect(c.isNoSpaceLang).toBe(true);
		expect(c.tokens).toHaveLength(7);
		expect(correctAnswerText(c)).toBe('我喜欢学习中文');
	});
});

describe('cloze: answers', () => {
	const c = build('The old cat sat down quietly', seq(0.5, 0.9))!;
	const inOrder = c.blankIndices.map((at, id) => ({ id, text: c.tokens[at] }));
	it('the chips in the order of the blanks are correct, case ignored; another order or count is not', () => {
		expect(sequenceIsCorrect(c, inOrder)).toBe(true);
		expect(sequenceIsCorrect(c, inOrder.map((b) => ({ ...b, text: b.text.toUpperCase() })))).toBe(true);
		expect(sequenceIsCorrect(c, [...inOrder].reverse())).toBe(false);
		expect(sequenceIsCorrect(c, inOrder.slice(1))).toBe(false);
	});
	it('the answer shown for a wrong scramble is the whole sentence; for a blank the word', () => {
		expect(correctAnswerText(c)).toBe('The old cat sat down quietly');
		const b = build(Array.from({ length: 22 }, (_, i) => `wor${i}`).join(' '), seq(0.5, 0.9))!;
		expect(correctAnswerText(b)).toBe('wor0');
	});
});

describe('cloze: pool and shuffle', () => {
	it('the pool is the distinct letter runs of the lesson', () => {
		expect(preparePool(["It's a nice day.", 'A nice, nice day!'], 'en').sort()).toEqual(['A', 'Its', 'a', 'day', 'nice']);
	});
	it('shuffled keeps the items and does not touch its input', () => {
		const input = [1, 2, 3, 4, 5];
		expect(shuffled(input, seq(0.3, 0.7, 0.1, 0.9)).sort()).toEqual(input);
		expect(input).toEqual([1, 2, 3, 4, 5]);
	});
});
