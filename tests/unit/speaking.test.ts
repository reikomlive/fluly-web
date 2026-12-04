import { describe, expect, it } from 'vitest';
import {
	attemptDoc, buildSpeakingPlan, containsForm, correctionStyleLabel, feedbackRequest, imitativeFeedback, localFeedback, matchFeedback, nextSpeakingCounters, noSpeechFeedback,
	normalizeCorrectionStyle, parseServerFeedback, singleExercisePlan, speakingEvidence, transcriptMatch, type SpeakingLesson
} from '../../src/lib/domain/speaking';
import type { VocabularyItem } from '../../src/lib/domain/vocabulary';

const lines = [
	'Today the scientists announced a remarkable discovery in Madrid.',
	'The research team studied the ancient material for several years.',
	'Their results could change how communities protect local history.',
	'Experts will publish the complete evidence later this month.',
	'Yes.'
];
const lesson = (over: Partial<SpeakingLesson> = {}): SpeakingLesson => ({
	id: 'les1', title: 'Big News', language: 'en', type: 'text', chunks: lines, starts: null, ends: null, mediaUrl: null, ...over
});
const word = (w: string, over: Partial<VocabularyItem> = {}) => ({ word: w, language: 'en', sourceLessonId: 'les1', ...over }) as VocabularyItem;

describe('speaking plan (ContentSpeakingBuilder)', () => {
	it('builds the five tasks in order with their ids and types', () => {
		const plan = buildSpeakingPlan(lesson());
		expect(plan.tasks.map((t) => t.type)).toEqual(['retell', 'opinion', 'rolePlay', 'repeat', 'shadow']);
		expect(plan.tasks.map((t) => t.id)).toEqual(['les1_retell', 'les1_opinion', 'les1_role_play', 'les1_repeat', 'les1_shadow']);
		expect(plan.sourceTitle).toBe('Big News');
	});

	it('vocabulary: learned words of this lesson first; fewer than five are topped up from the text (4+ letters, no stop words, max 8)', () => {
		const plan = buildSpeakingPlan(lesson(), [word('discovery'), word('Discovery'), word('other', { sourceLessonId: 'zzz' }), word('fr', { language: 'fr' })]);
		expect(plan.vocabulary[0]).toBe('discovery');
		expect(plan.vocabulary.filter((w) => w.toLowerCase() === 'discovery')).toHaveLength(1);
		expect(plan.vocabulary).not.toContain('other');
		expect(plan.vocabulary).not.toContain('that');
		expect(plan.vocabulary.length).toBe(8);
		expect(plan.vocabulary.every((w) => w.length >= 4 || w === 'discovery')).toBe(true);
	});

	it('five learned words or more are used as they are (at most ten)', () => {
		const many = Array.from({ length: 12 }, (_, i) => word(`word${i}`));
		expect(buildSpeakingPlan(lesson(), many).vocabulary).toEqual(many.slice(0, 10).map((w) => w.word));
	});

	it('a word with no source lesson counts when the lesson text contains it', () => {
		const plan = buildSpeakingPlan(lesson(), [word('Madrid', { sourceLessonId: null }), word('Paris', { sourceLessonId: null })]);
		expect(plan.vocabulary[0]).toBe('Madrid');
		expect(plan.vocabulary).not.toContain('Paris');
	});

	it('retell and role-play use the first words, opinion skips two; instructions name the title and the five hint words', () => {
		const learned = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf'].map((w) => word(w));
		const [retell, opinion, role] = buildSpeakingPlan(lesson(), learned).tasks;
		expect(retell.targetVocabulary).toEqual(['alpha', 'bravo', 'charlie', 'delta', 'echo']);
		expect(retell.instruction).toBe('Explain the main events or ideas. Try to use: alpha, bravo, charlie, delta, echo.');
		expect(opinion.targetVocabulary).toEqual(['charlie', 'delta', 'echo', 'foxtrot', 'golf']);
		expect(opinion.instruction).toBe('What did you find interesting, surprising, useful, or questionable about “Big News”? Explain why.');
		expect(role.targetVocabulary).toHaveLength(6);
		expect(role.instruction).toContain('Imagine a friend asks you about “Big News”.');
		expect(retell.sourceExcerpt).toBe(lines.slice(0, 3).join(' '));
	});

	it('repeat and shadow take lines of 3 to 18 words that carry vocabulary; the second one is the next such line', () => {
		const plan = buildSpeakingPlan(lesson(), ['discovery', 'research', 'results', 'evidence', 'history'].map((w) => word(w)));
		const [, , , repeat, shadow] = plan.tasks;
		expect(repeat.targetText).toBe(lines[0]);
		expect(shadow.targetText).toBe(lines[1]);
		expect(repeat.targetVocabulary).toEqual(['discovery']);
		expect(repeat.sourceExcerpt).toBeNull();
		expect(repeat.instruction).toBe('Listen, then repeat the line clearly at your own pace.');
	});

	it('timing and audio: a direct audio lesson gives the clip of the line; other lessons give none', () => {
		const starts = [0, 4, 8, 12, 16];
		const ends = [4, 8, 12, 16, 17];
		const audio = buildSpeakingPlan(lesson({ type: 'audio', mediaUrl: 'https://cdn.example.com/a.mp3', starts, ends }));
		expect(audio.tasks[3]).toMatchObject({ audioUrl: 'https://cdn.example.com/a.mp3', audioStart: 0, audioEnd: 4 });
		expect(audio.tasks[4]).toMatchObject({ audioStart: 4, audioEnd: 8 });
		const yt = buildSpeakingPlan(lesson({ type: 'audio', mediaUrl: 'https://www.youtube.com/watch?v=abcdefghijk', starts, ends }));
		expect(yt.tasks[3].audioUrl).toBeNull();
		expect(buildSpeakingPlan(lesson()).tasks[3]).toMatchObject({ audioUrl: null, audioStart: null, audioEnd: null });
	});

	it('a lesson with no usable line falls back to its title; all lines too short use the first one', () => {
		expect(buildSpeakingPlan(lesson({ chunks: [] })).tasks[3].targetText).toBe('Big News');
		expect(buildSpeakingPlan(lesson({ chunks: ['Hi.', 'Yes.'] })).tasks[3].targetText).toBe('Hi.');
	});

	it('the Today step keeps only the first task', () => {
		const plan = singleExercisePlan(buildSpeakingPlan(lesson()));
		expect(plan.tasks.map((t) => t.type)).toEqual(['retell']);
	});

	it('containsForm matches whole words in any case, with letters from any script', () => {
		expect(containsForm('The Cat sat', 'cat')).toBe(true);
		expect(containsForm('category', 'cat')).toBe(false);
		expect(containsForm('él está aquí', 'está')).toBe(true);
		expect(containsForm('x', '  ')).toBe(false);
	});
});

describe('feedback', () => {
	const plan = buildSpeakingPlan(lesson(), ['discovery', 'results', 'history', 'evidence', 'research'].map((w) => word(w)));
	const retell = plan.tasks[0];
	const repeat = plan.tasks[3];

	it('local feedback: fluency over 30 words (8 for repeat and shadow) at 60%, vocabulary coverage at 40%', () => {
		const f = localFeedback(retell, 'the discovery and the results');
		expect(f.vocabularyUsed).toEqual(['discovery', 'results']);
		expect(f.score).toBeCloseTo((5 / 30) * 0.6 + (2 / 5) * 0.4, 6);
		expect(f.summary).toBe('Good speaking practice. You connected your answer to the lesson vocabulary.');
		expect(f.generatedByAi).toBe(false);
		expect(f.scoreLabel).toBe('Transcript estimate');
		expect(f.corrections).toEqual([]);
		expect(localFeedback(repeat, 'one two three four five six seven eight nine').score).toBeCloseTo(0.6 + 0.4 * (repeat.targetVocabulary.length === 0 ? 0.7 : 0), 6);
	});

	it('local feedback: no vocabulary used asks for a lesson phrase; no target words counts coverage as .7; the score stays in 0..1', () => {
		expect(localFeedback(retell, 'hello there').summary).toBe('Good start. Try again and include one highlighted lesson phrase.');
		const bare = { ...retell, targetVocabulary: [] };
		expect(localFeedback(bare, 'hello').summary).toBe('Good speaking practice. You connected your answer to the lesson vocabulary.');
		expect(localFeedback(bare, 'a '.repeat(100)).score).toBeLessThanOrEqual(1);
		expect(localFeedback(bare, '  spaced   out  ').correctedVersion).toBe('spaced out');
	});

	it('no speech has a zero score and no corrections', () => {
		expect(noSpeechFeedback()).toMatchObject({ score: 0, corrections: [], correctedVersion: '' });
	});

	it('transcript match is the trigram Jaccard of the lowercased text without punctuation', () => {
		expect(transcriptMatch('Hello, world!', 'hello world')).toBe(1);
		expect(transcriptMatch('', 'x')).toBe(0);
		expect(transcriptMatch('abcd', 'abce')).toBeCloseTo(1 / 3, 6);
		expect(transcriptMatch('ab', 'ab c')).toBe(0.6); // too short for trigrams: containment
		expect(transcriptMatch('ab', 'xy')).toBe(0);
	});

	it('the match feedback has five bands', () => {
		expect(matchFeedback(0.95)).toBe('The speech recognizer matched the model phrase closely.');
		expect(matchFeedback(0.8)).toBe('Most of the model phrase appeared in the transcript.');
		expect(matchFeedback(0.6)).toBe('Some words matched. Try the phrase once more.');
		expect(matchFeedback(0.4)).toBe('The transcript differs from the model phrase. Try a shorter group.');
		expect(matchFeedback(0.1)).toContain('did not catch much');
	});

	it('repeat feedback: the model line is the corrected version; a weak match gets a style dependent hint', () => {
		const exact = imitativeFeedback(repeat, repeat.targetText!, 'strict');
		expect(exact).toMatchObject({ score: 1, corrections: [], correctedVersion: repeat.targetText, scoreLabel: 'Transcript match', generatedByAi: false });
		expect(imitativeFeedback(repeat, 'something else entirely', 'gentle').corrections).toEqual(['Listen once more and copy one short sound group at a time.']);
		expect(imitativeFeedback(repeat, 'something else entirely', 'strict').corrections[0]).toMatch(/^Compare your recognized words/);
	});

	it('the correction style: informal is moderate, unknown is gentle; labels are the screen texts', () => {
		expect(normalizeCorrectionStyle('INFORMAL')).toBe('moderate');
		expect(normalizeCorrectionStyle('every-mistake')).toBe('every-mistake');
		expect(normalizeCorrectionStyle(undefined)).toBe('gentle');
		expect(normalizeCorrectionStyle('loud')).toBe('gentle');
		expect(['gentle', 'moderate', 'strict', 'every-mistake'].map((s) => correctionStyleLabel(s as 'gentle'))).toEqual(['Gentle', 'Moderate', 'Strict', 'Every mistake']);
	});

	it('the server answer: kept as the AI feedback, the score clamped; not configured or malformed means no answer', () => {
		const ok = parseServerFeedback({ configured: true, summary: ' Nice ', correctedVersion: 'A', corrections: ['x', 3, ' '], vocabularyUsed: ['y'], score: 7 });
		expect(ok).toMatchObject({ summary: 'Nice', correctedVersion: 'A', corrections: ['x'], vocabularyUsed: ['y'], score: 1, scoreLabel: 'AI transcript estimate', generatedByAi: true });
		expect(parseServerFeedback({ summary: 's', score: -1 })!.score).toBe(0);
		expect(parseServerFeedback({ summary: 's' })!.score).toBe(0.5);
		expect(parseServerFeedback({ configured: false })).toBeNull();
		expect(parseServerFeedback({ summary: '' })).toBeNull();
		expect(parseServerFeedback(null)).toBeNull();
		expect(parseServerFeedback('x')).toBeNull();
	});

	it('the request carries fields only (no prompt), inside the server limits', () => {
		const body = feedbackRequest({ plan, task: retell, transcript: ' a   b ' + 'x'.repeat(3000), style: 'strict', language: 'en' });
		expect(Object.keys(body).sort()).toEqual(['excerpt', 'language', 'sourceTitle', 'style', 'taskType', 'transcript', 'vocabulary']);
		expect((body.transcript as string).length).toBe(2000);
		expect((body.vocabulary as string[]).length).toBeLessThanOrEqual(20);
		expect(body).toMatchObject({ taskType: 'retell', style: 'strict', language: 'en', sourceTitle: 'Big News', excerpt: retell.sourceExcerpt });
	});
});

describe('what an attempt writes', () => {
	const plan = buildSpeakingPlan(lesson(), ['discovery', 'results', 'history', 'evidence', 'research'].map((w) => word(w)));
	const [retell, , , repeat] = plan.tasks;
	const feedback = { summary: 'Fine', correctedVersion: 'Fixed', corrections: ['c'], vocabularyUsed: ['discovery'], score: 0.62, scoreLabel: 'AI transcript estimate', generatedByAi: true };

	it('contentSpeakingAttempts document: Flutter fields, server time, no audio', () => {
		const doc = attemptDoc({ plan, task: retell, transcript: ' I spoke ', style: 'moderate', feedback, attemptNumber: 2 });
		expect(doc).toEqual({
			sourceLessonId: 'les1', sourceTitle: 'Big News', language: 'en', taskId: 'les1_retell', taskType: 'retell', transcript: 'I spoke',
			targetVocabulary: retell.targetVocabulary, vocabularyUsed: ['discovery'], correctionStyle: 'moderate', feedbackSummary: 'Fine', correctedVersion: 'Fixed',
			corrections: ['c'], score: 0.62, feedbackGeneratedByAi: true, attemptNumber: 2, createdAt: { $serverTimestamp: true }
		});
	});

	it('mastery: spoken production at .55, content_speaking_<type>, the lesson as source, the metric of how it was judged', () => {
		const ev = speakingEvidence({ userId: 'u1', plan, task: retell, feedback });
		expect(ev).toMatchObject({
			userId: 'u1', language: 'en', ability: 'spokenProduction', score: 0.62, reliability: 0.55, source: 'content_speaking_retell', sourceId: 'les1',
			description: 'Retell what happened after “Big News”: 62%'
		});
		expect(ev.metadata).toMatchObject({ taskId: 'les1_retell', vocabularyUsed: ['discovery'], feedbackMetric: 'ai_transcript_evaluation', phoneticAssessment: false });
		expect(speakingEvidence({ userId: 'u1', plan, task: retell, feedback: { ...feedback, generatedByAi: false } }).metadata?.feedbackMetric).toBe('local_transcript_heuristic');
	});

	it('mastery of repeat and shadow: reliability .2, transcript similarity', () => {
		const ev = speakingEvidence({ userId: 'u1', plan, task: repeat, feedback: { ...feedback, score: 0.8 } });
		expect(ev).toMatchObject({ reliability: 0.2, source: 'content_speaking_repeat', description: 'Transcript match for “Big News”: 80%' });
		expect(ev.metadata?.feedbackMetric).toBe('speech_to_text_transcript_similarity');
		const shadow = speakingEvidence({ userId: 'u1', plan, task: plan.tasks[4], feedback });
		expect(shadow).toMatchObject({ reliability: 0.2, source: 'content_speaking_shadow' });
		expect(speakingEvidence({ userId: 'u1', plan, task: plan.tasks[2], feedback }).source).toBe('content_speaking_rolePlay');
	});

	it('the evidence language is the code of the lesson language', () => {
		const spanish = buildSpeakingPlan(lesson({ language: 'Spanish' }));
		expect(speakingEvidence({ userId: 'u1', plan: spanish, task: spanish.tasks[0], feedback }).language).toBe('es');
	});

	it('today counter: +1 on the same local day, 1 on a new day or the first time', () => {
		const now = new Date(2026, 11, 4, 15, 0);
		expect(nextSpeakingCounters({ todaySpeakingPracticesCompleted: 2, lastSpeakingPracticeDate: new Date(2026, 11, 4, 8, 0) }, now)).toEqual({ todaySpeakingPracticesCompleted: 3, lastSpeakingPracticeDate: now });
		expect(nextSpeakingCounters({ todaySpeakingPracticesCompleted: 5, lastSpeakingPracticeDate: new Date(2026, 11, 3, 23, 59) }, now).todaySpeakingPracticesCompleted).toBe(1);
		expect(nextSpeakingCounters({ todaySpeakingPracticesCompleted: 0, lastSpeakingPracticeDate: null }, now).todaySpeakingPracticesCompleted).toBe(1);
	});
});
