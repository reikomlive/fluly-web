import { describe, expect, it } from 'vitest';
import { approvedComprehensionChecks, clipRange, evidenceFor, fallbackDurationSeconds, keyPhrases, practiceLabel, selectChecks, unscoredComprehensionChecks, vocabularyChecks } from '../../src/lib/domain/podcast-study';
import { hasDirectAudioUrl, isPodcast } from '../../src/lib/domain/media';

const transcript = [
	{ text: 'Today the scientists announced a remarkable discovery in Madrid.', start: 0, end: 4 },
	{ text: 'The research team studied the ancient material for several years.', start: 4, end: 8 },
	{ text: 'Their results could change how communities protect local history.', start: 8, end: 12 },
	{ text: 'Experts will publish the complete evidence later this month.', start: 12, end: 16 }
];
const pilot = { id: 'pilot', prompt: 'Why did they visit the park?', options: ['To exercise', 'To enjoy nature', 'To meet a friend'], answer: 'To enjoy nature', start: 4, end: 8, reviewStatus: 'practiceOnly' };
const approved = { ...pilot, id: 'reviewed', reviewStatus: 'approvedHuman', reviewerId: 'editor', reviewedAt: '2026-11-01T00:00:00Z' };

describe('podcast study builder (port of podcast_study_builder_test.dart)', () => {
	it('builds timestamped key phrases', () => {
		const phrases = keyPhrases(transcript, 3);
		expect(phrases).toHaveLength(3);
		expect(phrases[0].start).toBe(0);
		expect(phrases.every((p) => p.end > p.start)).toBe(true);
	});

	it('builds deterministic transcript vocabulary checks', () => {
		const checks = vocabularyChecks(transcript, 2);
		expect(checks.length).toBeGreaterThan(0);
		expect(checks[0].prompt).toContain('_____');
		expect(checks[0].options).toContain(checks[0].answer);
		expect(new Set(checks[0].options).size).toBe(checks[0].options.length);
		expect(checks[0].options).toHaveLength(3);
		expect(checks[0].options).toEqual([...checks[0].options].sort());
		expect(checks[0].id).toBe('check_0.00');
		expect(checks[0].isCuratedComprehension || checks[0].isPracticeOnly).toBe(false);
		expect(vocabularyChecks(transcript, 2)).toEqual(checks);
	});

	it('transcript checks default to at most three and need two distractors', () => {
		expect(vocabularyChecks(transcript).length).toBeLessThanOrEqual(3);
		expect(vocabularyChecks([{ text: 'aaaaa bbbbb aaaaa bbbbb aaaaa', start: 0, end: 2 }])).toEqual([]);
		expect(vocabularyChecks([])).toEqual([]);
	});

	it('keeps pilot clips out of approved listening evidence', () => {
		const invalid = { ...pilot, id: 'bad', start: 'invalid' };
		const pilots = unscoredComprehensionChecks([invalid, pilot, pilot, approved]);
		expect(pilots).toHaveLength(1);
		expect(pilots[0]).toMatchObject({ id: 'pilot', end: 8, isPracticeOnly: true, isCuratedComprehension: false });
		const reviewed = approvedComprehensionChecks([pilot, approved]);
		expect(reviewed).toHaveLength(1);
		expect(reviewed[0].isCuratedComprehension).toBe(true);
	});
});

describe('curated check validation', () => {
	const ok = (over: Record<string, unknown> = {}, list = approvedComprehensionChecks) => list([{ ...approved, ...over }]);

	it('needs a reviewer and a review time', () => {
		expect(ok()).toHaveLength(1);
		expect(ok({ reviewerId: '  ' })).toEqual([]);
		expect(ok({ reviewerId: undefined })).toEqual([]);
		expect(ok({ reviewedAt: undefined })).toEqual([]);
		expect(ok({ reviewedAt: 'not a date' })).toEqual([]);
		expect(ok({ reviewedAt: { seconds: 1, nanoseconds: 0 } })).toHaveLength(1);
		expect(ok({ reviewedAt: new Date() })).toHaveLength(1);
		expect(ok({ reviewStatus: 'pending' })).toEqual([]);
	});

	it('needs three or more unique options that contain the answer', () => {
		expect(ok({ options: ['a', 'b'], answer: 'a' })).toEqual([]);
		expect(ok({ options: ['a', 'A', 'b'], answer: 'a' })).toEqual([]);
		expect(ok({ options: ['a', 'b', 'c'], answer: 'z' })).toEqual([]);
		expect(ok({ options: ['a', '', 'c'], answer: 'a' })).toEqual([]);
		expect(ok({ options: ['a', 'b', 3], answer: 'a' })).toEqual([]);
		expect(ok({ options: 'abc' })).toEqual([]);
		// the answer takes the option's own spelling
		expect(ok({ options: [' Alpha ', 'b', 'c'], answer: 'alpha' })[0]).toMatchObject({ answer: 'Alpha', options: ['Alpha', 'b', 'c'] });
	});

	it('limits the prompt to 300 characters and the clip to 90 seconds', () => {
		expect(ok({ prompt: 'x'.repeat(300) })).toHaveLength(1);
		expect(ok({ prompt: 'x'.repeat(301) })).toEqual([]);
		expect(ok({ prompt: '  ' })).toEqual([]);
		expect(ok({ start: 0, end: 90 })).toHaveLength(1);
		expect(ok({ start: 0, end: 90.5 })).toEqual([]);
		expect(ok({ start: 5, end: 5 })).toEqual([]);
		expect(ok({ start: 5, end: 4 })).toEqual([]);
		expect(ok({ start: -1, end: 4 })).toEqual([]);
		expect(ok({ end: 'later' })).toEqual([]);
		expect(ok({ id: ' ' })).toEqual([]);
	});

	it('an approved check may have no end; a pilot check needs one', () => {
		expect(ok({ end: undefined })[0].end).toBeNull();
		expect(ok({ end: null })[0].end).toBeNull();
		expect(ok({ end: undefined, reviewStatus: 'practiceOnly' }, unscoredComprehensionChecks)).toEqual([]);
	});

	it('takes at most five, skips duplicates and non-objects, and keeps the explanation', () => {
		const many = Array.from({ length: 8 }, (_, i) => ({ ...approved, id: `c${i}` }));
		expect(approvedComprehensionChecks(many).map((c) => c.id)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4']);
		expect(approvedComprehensionChecks([approved, approved, 'x', null, [approved]])).toHaveLength(1);
		expect(approvedComprehensionChecks('nope')).toEqual([]);
		expect(approvedComprehensionChecks(many, 0)).toEqual([]);
		expect(approvedComprehensionChecks([{ ...approved, explanation: ' Because. ' }])[0].explanation).toBe('Because.');
	});
});

describe('episode duration and selection', () => {
	it('uses the larger of the declared duration and the transcript end', () => {
		expect(fallbackDurationSeconds(null, [])).toBe(0);
		expect(fallbackDurationSeconds(120, transcript)).toBe(120);
		expect(fallbackDurationSeconds(5, transcript)).toBe(16);
		expect(fallbackDurationSeconds('1:02:03', [])).toBe(3723);
		expect(fallbackDurationSeconds('12:30', [])).toBe(750);
		expect(fallbackDurationSeconds('95.4', [])).toBe(95);
		expect(fallbackDurationSeconds('abc', [])).toBe(0);
		expect(fallbackDurationSeconds(99999999, [])).toBe(604800);
		expect(fallbackDurationSeconds(null, [{ text: 'x', start: 0, end: 3.5 }])).toBe(4);
	});

	const src = (o: Record<string, unknown> = {}) => ({ approved: null, practice: null, duration: null, ...o });

	it('approved checks win, then pilot checks, then transcript vocabulary', () => {
		expect(selectChecks(src({ approved: [approved], practice: [pilot] }), transcript)[0].id).toBe('reviewed');
		expect(selectChecks(src({ approved: [], practice: [pilot] }), transcript)[0].id).toBe('pilot');
		expect(selectChecks(src(), transcript)[0].id).toMatch(/^check_/);
		expect(selectChecks(src(), [])).toEqual([]);
	});

	it('drops checks outside the episode, falling through to the next source', () => {
		const late = { ...approved, id: 'late', start: 100, end: 110 };
		expect(selectChecks(src({ approved: [late], practice: [pilot] }), transcript).map((c) => c.id)).toEqual(['pilot']);
		expect(selectChecks(src({ approved: [late], duration: 200 }), transcript).map((c) => c.id)).toEqual(['late']);
		// no known duration: nothing is dropped
		expect(selectChecks(src({ approved: [late] }), []).map((c) => c.id)).toEqual(['late']);
		// a check that starts at the very end does not fit
		expect(selectChecks(src({ approved: [{ ...approved, start: 16, end: undefined }] }), transcript)).not.toEqual([expect.objectContaining({ id: 'reviewed' })]);
	});

	it('clip range: the check end, else 20 seconds capped at the episode', () => {
		expect(clipRange({ start: 4, end: 8 }, 100)).toEqual({ start: 4, end: 8 });
		expect(clipRange({ start: 4, end: null }, 100)).toEqual({ start: 4, end: 24 });
		expect(clipRange({ start: 4, end: null }, 10)).toEqual({ start: 4, end: 10 });
		expect(clipRange({ start: 4, end: null }, 0)).toEqual({ start: 4, end: 24 });
	});
});

describe('mastery evidence and labels', () => {
	const lesson = { id: 'les1', title: 'Episode 1' };
	const [curated] = approvedComprehensionChecks([approved]);
	const [practice] = unscoredComprehensionChecks([pilot]);
	const [vocab] = vocabularyChecks(transcript);

	it('curated checks are listening comprehension at .6', () => {
		expect(evidenceFor(curated, true, lesson, 'u1', 'en')).toEqual({
			userId: 'u1', language: 'en', ability: 'listeningComprehension', score: 1, reliability: 0.6, source: 'reviewed_podcast_listening',
			sourceId: 'les1', taskId: 'reviewed', attemptId: 'reviewed', description: 'Episode 1'
		});
		expect(evidenceFor(curated, false, lesson, 'u1', 'en')?.score).toBe(0);
	});

	it('transcript checks are recognition vocabulary at .35; pilot checks write nothing', () => {
		expect(evidenceFor(vocab, true, lesson, 'u1', 'en')).toMatchObject({ ability: 'recognitionVocabulary', reliability: 0.35, source: 'podcast_vocabulary_check', taskId: vocab.id, attemptId: vocab.id });
		expect(evidenceFor(practice, true, lesson, 'u1', 'en')).toBeNull();
	});

	it('labels', () => {
		expect(practiceLabel(curated)).toBe('Listen and understand');
		expect(practiceLabel(practice)).toBe('Listen and understand');
		expect(practiceLabel(vocab)).toBe('Vocabulary');
	});
});

describe('podcast and direct audio detection', () => {
	it('isPodcast', () => {
		expect(isPodcast({ userId: 'system_podcast', source: 'x', metadata: {} })).toBe(true);
		expect(isPodcast({ userId: 'u', source: 'podcast_rss', metadata: {} })).toBe(true);
		expect(isPodcast({ userId: 'u', source: 'x', metadata: { contentType: 'podcast' } })).toBe(true);
		expect(isPodcast({ userId: 'u', source: 'x', metadata: {} })).toBe(false);
	});
	it('hasDirectAudioUrl', () => {
		expect(hasDirectAudioUrl({ type: 'audio', videoUrl: 'https://a.com/e.mp3' })).toBe(true);
		expect(hasDirectAudioUrl({ type: 'video', videoUrl: 'https://a.com/e.mp3' })).toBe(false);
		expect(hasDirectAudioUrl({ type: 'audio', videoUrl: 'https://www.youtube.com/watch?v=1' })).toBe(false);
		expect(hasDirectAudioUrl({ type: 'audio', videoUrl: 'https://youtu.be/1' })).toBe(false);
		expect(hasDirectAudioUrl({ type: 'audio', videoUrl: 'ftp://a.com/e.mp3' })).toBe(false);
		expect(hasDirectAudioUrl({ type: 'audio', videoUrl: null })).toBe(false);
	});
});
