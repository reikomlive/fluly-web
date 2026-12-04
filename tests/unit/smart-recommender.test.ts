import { describe, expect, it } from 'vitest';
import { type ScoreInput, adaptiveLevel, isShort, normalizeLevel, pickFromTop, reasonsFor, recommend, scoreLessons } from '../../src/lib/domain/smart-recommender';
import { NUDGE_PASS, nextPronunciationCounters, nudgeWord, pickTip } from '../../src/lib/domain/finder-tips';
import type { LessonCard } from '../../src/lib/domain/card';
import type { VocabularyItem } from '../../src/lib/domain/vocabulary';

const NOW = new Date('2026-12-04T00:00:00Z');
const c = (id: string, o: Partial<LessonCard> = {}): LessonCard => ({ id, title: id, language: 'fr', type: 'text', owner: 'user1', imageUrl: null, difficulty: 'B1', genre: 'general', seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: '2020-01-01T00:00:00Z', createdAtKind: 'string', mediaKind: 'none', ...o });
const base: ScoreInput = { level: 'intermediate', topics: [], mood: '', seen: new Set<string>(), now: NOW };
const score = (card: LessonCard, over: Partial<ScoreInput> = {}) => scoreLessons([card], 'fr', { ...base, ...over })[0].score;

describe('levels', () => {
	it('normalizes CEFR codes and words, intermediate when unknown', () => {
		expect([normalizeLevel('A1'), normalizeLevel('Beginner'), normalizeLevel('b2'), normalizeLevel('Upper Intermediate'), normalizeLevel('C1'), normalizeLevel('Advanced'), normalizeLevel('???')]).toEqual(['beginner', 'beginner', 'intermediate', 'intermediate', 'advanced', 'advanced', 'intermediate']);
	});
	it('the placement level wins over the profile level', () => {
		expect(adaptiveLevel({ inferredLevel: 'C1', level: 'A1' })).toBe('advanced');
		expect(adaptiveLevel({ inferredLevel: null, level: 'A2' })).toBe('beginner');
		expect(adaptiveLevel({ inferredLevel: null, level: null })).toBe('intermediate');
	});
});

describe('scoring (SmartRecommender._score)', () => {
	it('level match +3', () => {
		expect(score(c('a', { difficulty: 'B2' }))).toBe(3);
		expect(score(c('a', { difficulty: 'A1' }))).toBe(0);
	});
	it('topic in the genre or a tag +4, ignoring case', () => {
		expect(score(c('a', { genre: 'Cooking' }), { topics: ['cook'] })).toBe(7);
		expect(score(c('a', { tags: ['Travel'] }), { topics: ['travel'] })).toBe(7);
		expect(score(c('a'), { topics: ['  '] })).toBe(3);
	});
	it('mood heuristics', () => {
		expect(score(c('a', { text: 'x'.repeat(799) }), { mood: 'Short & quick' })).toBe(6);
		expect(score(c('a', { text: 'x'.repeat(800) }), { mood: 'Short & quick' })).toBe(3);
		expect(score(c('a', { genre: 'Music' }), { mood: 'Something fun' })).toBe(5);
		expect(score(c('a', { difficulty: 'C1' }), { mood: 'Challenge me', level: 'advanced' })).toBe(5);
		expect(score(c('a', { difficulty: 'A1' }), { mood: 'Easy mode today', level: 'beginner' })).toBe(5);
		expect(score(c('a', { genre: 'News' }), { mood: 'Real-world topic' })).toBe(6);
		// a genre word of more than three letters inside the mood text
		expect(score(c('a', { genre: 'Food culture' }), { mood: 'a story about food' })).toBe(5);
	});
	it('recency: +1 under 30 days, +1 more under 7', () => {
		expect(score(c('a', { createdAt: '2026-11-20T00:00:00Z' }))).toBe(4);
		expect(score(c('a', { createdAt: '2026-12-01T00:00:00Z' }))).toBe(5);
		expect(score(c('a', { createdAt: null }))).toBe(3);
	});
	it('system content +0.5', () => {
		expect(score(c('a', { owner: 'system_course' }))).toBe(3.5);
	});
	it('a lesson in the history is penalised by 5', () => {
		expect(score(c('a'), { seen: new Set(['a']) })).toBe(-2);
	});
	it('sorts best first, keeps the language, falls back to every lesson when none matches', () => {
		const list = [c('low', { difficulty: 'A1' }), c('high', { difficulty: 'B1' }), c('es', { language: 'es', difficulty: 'B1', genre: 'x' })];
		expect(scoreLessons(list, 'fr', base).map((s) => s.card.id)).toEqual(['high', 'low']);
		expect(scoreLessons(list, 'de', base).map((s) => s.card.id)).toEqual(['high', 'es', 'low']);
	});
	it('a short lesson without text is one of five minutes or less', () => {
		expect(isShort(c('a', { durationSeconds: 300 }))).toBe(true);
		expect(isShort(c('a', { durationSeconds: 301 }))).toBe(false);
		expect(isShort(c('a'))).toBe(false);
	});
});

describe('pick and reasons', () => {
	const list = [c('1', { genre: 'a' }), c('2', { genre: 'b' }), c('3', { genre: 'c' }), c('4', { difficulty: 'A1' })];
	it('picks one of the best three, by the random source', () => {
		const s = scoreLessons(list, 'fr', base);
		expect(pickFromTop(s, () => 0)!.card.id).toBe('1');
		expect(pickFromTop(s, () => 0.99)!.card.id).toBe('3');
		expect(pickFromTop([], () => 0)).toBeNull();
	});
	it('shows the best local result even when its score is under 2 (no AI step)', () => {
		const r = recommend([c('only', { difficulty: 'A1' })], 'fr', base)!;
		expect(r.card.id).toBe('only');
		expect(r.score).toBeLessThan(2);
		expect(recommend([], 'fr', base)).toBeNull();
	});
	it('reasons: level, topic, mood, curated', () => {
		expect(reasonsFor(c('a', { genre: 'Cooking', owner: 'system_x' }), { level: 'intermediate', topics: ['cook'], mood: ' Something fun ' })).toEqual([
			{ kind: 'level', level: 'intermediate' }, { kind: 'topic', genre: 'Cooking' }, { kind: 'mood', mood: 'Something fun' }, { kind: 'system' }
		]);
		expect(reasonsFor(c('a', { difficulty: 'A1' }), base)).toEqual([]);
	});
});

const w = (word: string, o: Partial<VocabularyItem> = {}) => ({ word, translation: 't', status: 1, ...o }) as VocabularyItem;
const words = (n: number) => Array.from({ length: n }, (_, i) => w(`w${i}`));
describe('tips (FabBehaviourObserver)', () => {
	it('more than 8 due: the review reminder, without advancing the rotation', () => {
		expect(pickTip({ words: words(5), due: 9, streakDays: 5, xp: 10 }, 2)).toEqual({ tip: { kind: 'review', n: 9, rest: 0 }, next: 2 });
		expect(pickTip({ words: words(5), due: 8, streakDays: 0, xp: 0 }, 0)!.tip.kind).not.toBe('review');
	});
	it('46 to 49 words into a fifty: the milestone', () => {
		expect(pickTip({ words: words(48), due: 0, streakDays: 0, xp: 0 }, 0)!.tip).toEqual({ kind: 'milestone', n: 50, rest: 2 });
		expect(pickTip({ words: words(96), due: 0, streakDays: 0, xp: 0 }, 0)!.tip).toEqual({ kind: 'milestone', n: 100, rest: 4 });
		expect(pickTip({ words: words(45), due: 0, streakDays: 0, xp: 0 }, 0)!.tip.kind).not.toBe('milestone');
	});
	it('the home pool rotates through find, streak (3+ days), XP (above 0) and saved words, and wraps', () => {
		const input = { words: words(3), due: 0, streakDays: 3, xp: 40 };
		const seq: string[] = [];
		let i = 0;
		for (let k = 0; k < 5; k++) {
			const r = pickTip(input, i)!;
			seq.push(r.tip.kind);
			i = r.next;
		}
		expect(seq).toEqual(['find', 'streak', 'xp', 'words', 'find']);
		expect(pickTip({ words: [], due: 0, streakDays: 2, xp: 0 }, 7)).toEqual({ tip: { kind: 'find', n: 0, rest: 0 }, next: 0 });
	});
});

describe('pronunciation word', () => {
	it('learning or known, a translation, more than two letters', () => {
		const list = [w('ab'), w('new', { status: 0 }), w('notr', { translation: '' }), w('good')];
		expect(nudgeWord(list, () => 0)!.word).toBe('good');
		expect(nudgeWord([w('ab')])).toBeNull();
		expect(NUDGE_PASS).toBe(0.7);
	});
});

describe('pronunciation counters', () => {
	it('count up on the same day, restart the day count on a new one', () => {
		const now = new Date(2026, 11, 4, 10);
		expect(nextPronunciationCounters({ pronunciationsCompleted: 5, todayPronunciationsCompleted: 2, lastPronunciationDate: new Date(2026, 11, 4, 1) }, now)).toEqual({ pronunciationsCompleted: 6, todayPronunciationsCompleted: 3, lastPronunciationDate: now });
		expect(nextPronunciationCounters({ pronunciationsCompleted: 5, todayPronunciationsCompleted: 2, lastPronunciationDate: new Date(2026, 11, 3, 23) }, now).todayPronunciationsCompleted).toBe(1);
		expect(nextPronunciationCounters({ pronunciationsCompleted: 0, todayPronunciationsCompleted: 0, lastPronunciationDate: null }, now).todayPronunciationsCompleted).toBe(1);
	});
});
