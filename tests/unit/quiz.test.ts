import { describe, expect, it } from 'vitest';
import { checkAnswer, cleanAnswer, currentQuestion, deselectWord, nextQuestion, parseQuizQuestion, quizProgress, reviveQuiz, selectWord, startQuiz, type Shuffle } from '../../src/lib/domain/quiz';

const keep: Shuffle = (a) => [...a];
const raw = [
	{ id: 'q1', type: 'target_to_native', targetSentence: 'Je suis ici', correctAnswer: 'I am here.', options: ['I', 'am', 'here', 'there'] },
	{ id: 'q2', type: 'native_to_target', targetSentence: 'Good day', correctAnswer: 'Bon jour', options: ['Bon', 'jour', 'nuit'] }
];

describe('QuizQuestion.fromMap', () => {
	it('uses the Tatoeba keys and builds the word bank from the answer when options are empty', () => {
		const q = parseQuizQuestion({ id: 7, nativeSentence: 'Where is it, now?', targetSentence: 'Où est-ce ?', audioUrl: 'https://a/x.mp3', videoStart: 1, videoEnd: 2.5 });
		expect(q).toMatchObject({ id: '7', type: 'target_to_native', correctAnswer: 'Where is it, now?', audioUrl: 'https://a/x.mp3', videoStart: 1, videoEnd: 2.5, videoUrl: null });
		expect(q.options).toEqual(['Where', 'is', 'it', 'now']);
		expect(parseQuizQuestion({ question: 'Q', correctAnswer: 'A', options: [1, 'b'] })).toMatchObject({ targetSentence: 'Q', options: ['1', 'b'] });
	});
});

describe('QuizBloc rules', () => {
	it('starts with the first question shuffled, 5 hearts, nothing selected', () => {
		const s = startQuiz(raw, false, keep);
		expect(s).toMatchObject({ status: 'answering', currentIndex: 0, hearts: 5, correctAnswersCount: 0, selectedWords: [], availableWords: ['I', 'am', 'here', 'there'], questionChanged: true });
		expect(quizProgress(s)).toBe(0);
		expect(startQuiz([], false).status).toBe('error');
	});

	it('selecting moves a word to the answer, deselecting returns it; other states ignore taps', () => {
		let s = startQuiz(raw, false, keep);
		s = selectWord(s, 'am');
		s = selectWord(s, 'I');
		expect([s.selectedWords, s.availableWords, s.questionChanged]).toEqual([['am', 'I'], ['here', 'there'], false]);
		s = deselectWord(s, 'am');
		expect([s.selectedWords, s.availableWords]).toEqual([['I'], ['here', 'there', 'am']]);
		expect(selectWord({ ...s, status: 'correct' }, 'here')).toEqual({ ...s, status: 'correct' });
	});

	it('the answer is compared without case, punctuation and edge spaces', () => {
		expect(cleanAnswer('  I am HERE! ')).toBe('i am here');
		expect(cleanAnswer('Où est-ce ?')).toBe('où estce ');
		let s = startQuiz(raw, false, keep);
		for (const w of ['I', 'am', 'here']) s = selectWord(s, w);
		expect(checkAnswer(s)).toMatchObject({ status: 'correct', correctAnswersCount: 1, hearts: 5 });
	});

	it('a wrong answer costs a heart (never below 0), Premium keeps them, and Continue is refused at 0 hearts', () => {
		const s = checkAnswer(selectWord(startQuiz(raw, false, keep), 'there'));
		expect(s).toMatchObject({ status: 'incorrect', hearts: 4 });
		let free = { ...startQuiz(raw, false, keep), hearts: 1 };
		free = checkAnswer(selectWord(free, 'there'));
		expect(free.hearts).toBe(0);
		expect(nextQuestion(free, keep)).toBe(free);
		expect(reviveQuiz(free)).toMatchObject({ hearts: 5, isPremium: true });
		expect(checkAnswer(selectWord(startQuiz(raw, true, keep), 'there')).hearts).toBe(5);
	});

	it('next moves on with a fresh bank, then completes after the last question', () => {
		let s = startQuiz(raw, false, keep);
		for (const w of ['I', 'am', 'here']) s = selectWord(s, w);
		s = nextQuestion(checkAnswer(s), keep);
		expect(s).toMatchObject({ status: 'answering', currentIndex: 1, selectedWords: [], availableWords: ['Bon', 'jour', 'nuit'], questionChanged: true });
		expect(currentQuestion(s)?.id).toBe('q2');
		expect(quizProgress(s)).toBe(0.5);
		s = nextQuestion(checkAnswer(selectWord(s, 'Bon')), keep);
		expect(s.status).toBe('completed');
	});
});
