// ClozeController state (cloze_controller.dart): one practice session over the lesson's sentences.
import { buildChallenge, preparePool, sequenceIsCorrect, shuffled, type ClozeChallenge, type Rng, type WordBlock } from '../../domain/cloze';

export class ClozeSession {
	current = $state.raw<ClozeChallenge | null>(null);
	lastAnswerCorrect = $state<boolean | null>(null);
	streak = $state(0);
	answered = $state(false);
	building = $state(false);
	/** The chips still to place, and the ones placed in order. */
	bank = $state.raw<WordBlock[]>([]);
	sequence = $state.raw<WordBlock[]>([]);
	/** The "use it in a story" nudge after a correct smart blank (30%). */
	promptPractice = $state(false);
	/** Sentences already done, faded above the current one (`storyLog`). */
	log = $state.raw<string[]>([]);
	total = $state(0);
	index = $state(0);
	/** `_lastQuizzedWord`: set by a smart blank and kept for the rest of the session, so later correct answers can offer the nudge too. */
	lastQuizzedWord = $state<string | null>(null);

	private pool: string[] = [];

	constructor(
		private readonly language: string,
		private readonly rng: Rng = Math.random
	) {}

	get passive(): boolean {
		return this.current?.passive === true;
	}

	/** `initStorySession`. */
	start(chunks: readonly string[]): void {
		this.total = chunks.length;
		this.index = 0;
		this.log = [];
		this.pool = preparePool(chunks, this.language);
	}

	/** `buildChallenge`: false when nothing could be built. */
	build(sentence: string, index: number, startTime: number | null): boolean {
		this.answered = false;
		this.promptPractice = false;
		this.index = index;
		this.bank = [];
		this.sequence = [];
		const challenge = buildChallenge(sentence, index, this.pool, this.language, startTime, this.rng);
		this.current = challenge;
		if (!challenge) return false;
		if (challenge.quizzedWord) this.lastQuizzedWord = challenge.quizzedWord;
		this.bank = challenge.type === 'blank' ? [] : [...challenge.options];
		return true;
	}

	/** `commitCurrentToLog`. */
	commit(): void {
		if (this.current) this.log = [...this.log, this.current.fullOriginalText];
	}

	/** `addWordToSequence`: the last chip placed checks the answer. */
	place(block: WordBlock): void {
		if (this.answered || !this.current) return;
		this.bank = this.bank.filter((b) => b.id !== block.id);
		this.sequence = [...this.sequence, block];
		if (this.bank.length === 0) this.finalize(sequenceIsCorrect(this.current, this.sequence));
	}

	/** `removeWordFromSequence`. */
	unplace(block: WordBlock): void {
		if (this.answered) return;
		this.sequence = this.sequence.filter((b) => b.id !== block.id);
		this.bank = [...this.bank, block];
	}

	/** `submitBlankAnswer`. */
	answer(chosen: string): void {
		if (!this.current || this.answered) return;
		this.finalize(chosen === this.current.correctWord);
	}

	private finalize(correct: boolean): void {
		this.lastAnswerCorrect = correct;
		this.answered = true;
		if (correct) {
			this.streak += 1;
			if (this.lastQuizzedWord !== null && this.rng() > 0.7) this.promptPractice = true;
		} else this.streak = 0;
	}

	reset(): void {
		this.current = null;
		this.lastAnswerCorrect = null;
		this.answered = false;
		this.building = false;
		this.promptPractice = false;
		this.streak = 0;
		this.bank = [];
		this.sequence = [];
		this.log = [];
		this.total = 0;
		this.index = 0;
	}
}

export { shuffled };
