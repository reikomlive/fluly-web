// Port of QuizBloc (packages/shared_ui/lib/blocs/quiz) and QuizQuestion.fromMap (shared_models). Pure; shuffling is injected.

export interface QuizQuestion {
	id: string;
	type: string; // 'target_to_native' | 'native_to_target'
	targetSentence: string;
	correctAnswer: string;
	options: string[];
	audioUrl: string | null;
	videoUrl: string | null;
	videoStart: number | null;
	videoEnd: number | null;
}

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => (v === undefined || v === null ? null : String(v));
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** QuizQuestion.fromMap, including the word bank generated from the answer when `options` is empty (Tatoeba shaped data). */
export function parseQuizQuestion(m: Raw): QuizQuestion {
	const correct = String(m.correctAnswer ?? m.nativeSentence ?? '');
	let options = Array.isArray(m.options) ? m.options.map((o) => String(o)) : [];
	if (options.length === 0 && correct !== '') options = correct.replace(/[.,!?]/g, '').split(' ').filter((s) => s !== '');
	return {
		id: String(m.id ?? ''),
		type: String(m.type ?? 'target_to_native'),
		targetSentence: String(m.targetSentence ?? m.question ?? ''),
		correctAnswer: correct,
		options,
		audioUrl: str(m.audioUrl),
		videoUrl: str(m.videoUrl),
		videoStart: num(m.videoStart),
		videoEnd: num(m.videoEnd)
	};
}

export type QuizStatus = 'initial' | 'loading' | 'answering' | 'correct' | 'incorrect' | 'completed' | 'error';

export interface QuizState {
	status: QuizStatus;
	questions: QuizQuestion[];
	currentIndex: number;
	hearts: number;
	selectedWords: string[];
	availableWords: string[];
	isPremium: boolean;
	correctAnswersCount: number;
	errorMessage: string | null;
	/** true when a new question was just shown (the video must resync) */
	questionChanged: boolean;
}

export const initialQuizState = (): QuizState => ({
	status: 'initial', questions: [], currentIndex: 0, hearts: 5, selectedWords: [], availableWords: [], isPremium: false, correctAnswersCount: 0, errorMessage: null, questionChanged: false
});

export type Shuffle = <T>(items: T[]) => T[];
export const fisherYates: Shuffle = (items) => {
	const a = [...items];
	for (let i = a.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[a[i], a[j]] = [a[j], a[i]];
	}
	return a;
};

export const currentQuestion = (s: QuizState): QuizQuestion | null => (s.questions.length > 0 && s.currentIndex < s.questions.length ? s.questions[s.currentIndex] : null);
export const quizProgress = (s: QuizState): number => (s.questions.length === 0 ? 0 : s.currentIndex / s.questions.length);

/** QuizStartWithQuestions (and the tail of QuizLoadRequested). */
export function startQuiz(rawQuestions: unknown[], isPremium: boolean, shuffle: Shuffle = fisherYates): QuizState {
	try {
		const questions = rawQuestions.map((q) => parseQuizQuestion(q as Raw));
		if (questions.length === 0) return { ...initialQuizState(), status: 'error', errorMessage: 'No valid questions.' };
		return { ...initialQuizState(), status: 'answering', questions, availableWords: shuffle(questions[0].options), isPremium, questionChanged: true };
	} catch {
		return { ...initialQuizState(), status: 'error', errorMessage: 'Failed to parse unit data.' };
	}
}

export function selectWord(s: QuizState, word: string): QuizState {
	if (s.status !== 'answering') return s;
	const i = s.availableWords.indexOf(word);
	return { ...s, selectedWords: [...s.selectedWords, word], availableWords: i < 0 ? s.availableWords : s.availableWords.filter((_, k) => k !== i), questionChanged: false };
}

export function deselectWord(s: QuizState, word: string): QuizState {
	if (s.status !== 'answering') return s;
	const i = s.selectedWords.indexOf(word);
	return { ...s, selectedWords: i < 0 ? s.selectedWords : s.selectedWords.filter((_, k) => k !== i), availableWords: [...s.availableWords, word], questionChanged: false };
}

/** The comparison of QuizBloc._onCheckAnswer: lower case, trimmed, everything but word characters, spaces and Latin-1/Extended-A letters removed. */
export const cleanAnswer = (s: string): string => s.trim().toLowerCase().replace(/[^\w\sÀ-ſ]/g, '');

export function checkAnswer(s: QuizState): QuizState {
	const q = currentQuestion(s);
	if (!q) return s;
	if (cleanAnswer(s.selectedWords.join(' ')) === cleanAnswer(q.correctAnswer)) {
		return { ...s, status: 'correct', correctAnswersCount: s.correctAnswersCount + 1, questionChanged: false };
	}
	const hearts = s.isPremium ? s.hearts : Math.min(5, Math.max(0, s.hearts - 1));
	return { ...s, status: 'incorrect', hearts, questionChanged: false };
}

export function nextQuestion(s: QuizState, shuffle: Shuffle = fisherYates): QuizState {
	if (!s.isPremium && s.hearts <= 0) return s;
	const next = s.currentIndex + 1;
	if (next >= s.questions.length) return { ...s, status: 'completed', questionChanged: false };
	return { ...s, status: 'answering', currentIndex: next, selectedWords: [], availableWords: shuffle(s.questions[next].options), questionChanged: true };
}

/** QuizReviveRequested (after Premium): hearts back and unlimited. */
export const reviveQuiz = (s: QuizState): QuizState => ({ ...s, hearts: 5, isPremium: true, questionChanged: false });
