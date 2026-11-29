import { describe, expect, it } from 'vitest';
import { isAppropriate, rankLessons, type RecLesson, type RecUser } from '../../src/lib/domain/recommendation';
import { parseVocabularyItem, type VocabularyItem } from '../../src/lib/domain/vocabulary';
import { TOPIC_SYNONYMS } from '../../src/lib/domain/topic-synonyms-data';

const L = (id: string, difficulty: string, extra: Partial<RecLesson> = {}): RecLesson => ({
	id, title: id, genre: 'general', seriesTitle: null, tags: [], metadata: {}, difficulty, createdAt: null, text: '', ...extra
});
const user = (level: string, extra: Partial<RecUser> = {}): RecUser => ({ currentLanguage: 'fr', languageLevels: { fr: level }, topics: [], learningGoal: null, ...extra });
const none = new Map<string, VocabularyItem>();
const ids = (r: RecLesson[]) => r.map((l) => l.id);

describe('recommendation engine port', () => {
	it('ranks the learner\'s own level first, one below next, and pushes much harder lessons last', () => {
		const lessons = [L('c1', 'C1'), L('a1', 'A1'), L('b1', 'B1'), L('b2', 'B2'), L('a2', 'A2')];
		expect(ids(rankLessons({ lessons, vocab: none, user: user('B1') }))).toEqual(['b1', 'a2', 'a1', 'b2', 'c1']);
		expect(ids(rankLessons({ lessons, vocab: none, user: user('A1') }))[0]).toBe('a1');
	});
	it('safe pool: lessons above the level only follow when nothing fits', () => {
		const r = rankLessons({ lessons: [L('a1', 'A1'), L('b2', 'B2', { createdAt: '2026-11-27T00:00:00Z' })], vocab: none, user: user('A1'), now: new Date('2026-11-28T00:00:00Z') });
		expect(ids(r)).toEqual(['a1', 'b2']);
		expect(ids(rankLessons({ lessons: [L('b2', 'B2')], vocab: none, user: user('A1') }))).toEqual(['b2']);
	});
	it('seen lessons are penalised by 32', () => {
		const lessons = [L('x', 'A1'), L('y', 'A1')];
		expect(ids(rankLessons({ lessons, vocab: none, user: user('A1'), seen: new Set(['x']) }))).toEqual(['y', 'x']);
	});
	it('topic synonyms and learning goals add a boost', () => {
		const lessons = [L('plain', 'A1', { title: 'plain' }), L('trip', 'A1', { title: 'a hotel trip' })];
		expect(ids(rankLessons({ lessons, vocab: none, user: user('A1', { topics: ['travel'] }) }))[0]).toBe('trip');
		expect(ids(rankLessons({ lessons, vocab: none, user: user('A1', { learningGoal: 'I want to travel to Spain' }) }))[0]).toBe('trip');
		expect(TOPIC_SYNONYMS.travel).toContain('hotel');
		expect(Object.keys(TOPIC_SYNONYMS)).toHaveLength(20);
	});
	it('newer lessons win ties by up to 1.5 points, ids break exact ties', () => {
		const now = new Date('2026-11-28T00:00:00Z');
		const r = rankLessons({ lessons: [L('old', 'A1', { createdAt: '2020-01-01T00:00:00Z' }), L('new', 'A1', { createdAt: '2026-11-27T00:00:00Z' })], vocab: none, user: user('A1'), now });
		expect(ids(r)).toEqual(['new', 'old']);
		expect(ids(rankLessons({ lessons: [L('b', 'A1'), L('a', 'A1')], vocab: none, user: user('A1') }))).toEqual(['a', 'b']);
	});
	it('long fast media is penalised for early learners only', () => {
		const slow = L('slow', 'A1', { metadata: { speechRateWpm: 100, durationSeconds: 300 } });
		const fast = L('fast', 'A1', { metadata: { speechRateWpm: 200, durationSeconds: 2000 } });
		expect(ids(rankLessons({ lessons: [fast, slow], vocab: none, user: user('A1') }))).toEqual(['slow', 'fast']);
		expect(ids(rankLessons({ lessons: [fast, slow], vocab: none, user: user('B2') }))).toEqual(['fast', 'slow']); // tie broken by id
	});
	it('vocabulary coverage steers towards lessons the learner can mostly read (needs 15 learned words)', () => {
		const vocab = new Map<string, VocabularyItem>();
		const known = 'the cat sat on mat dog ran fast big red car sun moon star tree'.split(' ');
		known.forEach((w) => vocab.set(w, parseVocabularyItem({ word: w, baseForm: w, language: 'fr', status: 5, translation: 'x' }, w)));
		const easy = L('easy', 'A1', { text: 'the cat sat on the mat the dog ran fast' });
		const hard = L('hard', 'A1', { text: 'quantum entanglement defies classical intuition completely' });
		expect(ids(rankLessons({ lessons: [hard, easy], vocab, user: user('A1') }))).toEqual(['easy', 'hard']);
	});
	it('isAppropriate: only lessons at or below the learner tier may be pinned', () => {
		expect(isAppropriate(L('b2', 'B2'), user('A1'), none)).toBe(false);
		expect(isAppropriate(L('a1', 'A1'), user('A1'), none)).toBe(true);
		expect(isAppropriate(L('u', 'whatever'), user('A1'), none)).toBe(true);
	});
	it('empty input', () => expect(rankLessons({ lessons: [], vocab: none, user: user('A1') })).toEqual([]));
});
