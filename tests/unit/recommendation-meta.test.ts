// Card metadata in the ranking (RecommendationEngine: topic and goal text from lesson.metadata.values, speechRateWpm above 145 for tiers 0 and 1).
import { describe, expect, it } from 'vitest';
import { META_TEXT_MAX, metaTextOf, toCard, toRec, type LessonCard } from '../../src/lib/domain/card';
import { mapCatalogLesson } from '../../src/lib/domain/lesson';
import { rankLessons, type RecLesson, type RecUser } from '../../src/lib/domain/recommendation';

const card = (over: Partial<LessonCard> = {}): LessonCard => ({
	id: 'a', title: 't', language: 'fr', type: 'video', owner: 'system_native', imageUrl: null, difficulty: 'beginner', genre: 'g',
	seriesId: null, seriesTitle: null, seriesIndex: null, tags: [], durationSeconds: null, createdAt: null, createdAtKind: 'missing', mediaKind: 'video', ...over
});
const user = (over: Partial<RecUser> = {}): RecUser => ({ currentLanguage: 'fr', languageLevels: { fr: 'A1' }, topics: [], learningGoal: null, ...over });
const NOW = new Date('2026-01-01T00:00:00Z');
const scoreGap = (a: RecLesson, b: RecLesson, u: RecUser) => rankLessons({ lessons: [a, b], vocab: new Map(), user: u, now: NOW }).map((l) => l.id);

describe('card metadata in the recommender', () => {
	it('metaTextOf prints values as Dart does (maps as {k: v}, lists as [a, b]), lower case, cut to the cap', () => {
		expect(metaTextOf({ publisher: 'Travel FM', n: 3, ok: true, m: { a: 'X', b: [1, 'Y'] } })).toBe('travel fm 3 true {a: x, b: [1, y]}');
		expect(metaTextOf({ big: 'x'.repeat(META_TEXT_MAX + 50) })).toHaveLength(META_TEXT_MAX);
	});

	it('toCard keeps speechRateWpm (numbers and numeric strings only) and metaText; toRec hands both to the engine', () => {
		const lesson = mapCatalogLesson({ id: 'v', title: 'V', content: 'x', metadata: { durationSeconds: 100, speechRateWpm: '158.6', publisher: 'Voyage' } }, 'fr', 'system_native')!;
		const c = toCard(lesson, 'system_native');
		expect(c.speechRateWpm).toBe(158.6);
		expect(c.metaText).toContain('voyage');
		const rec = toRec(c);
		expect(rec.metadata).toEqual({ durationSeconds: 100, speechRateWpm: 158.6 });
		expect(rec.metaText).toBe(c.metaText);
		expect(toCard(lesson, 'o', false).metaText).toBeUndefined();
		expect(toCard({ ...lesson, metadata: { speechRateWpm: 'fast' } }, 'o').speechRateWpm).toBeUndefined();
	});

	it('a topic or goal found only in the metadata values boosts the lesson (+8 topic, +14 goal), as Flutter does', () => {
		const plain = toRec(card({ id: 'plain' }));
		const tagged = toRec(card({ id: 'tagged', metaText: 'sponsored by travel weekly' }));
		expect(scoreGap(plain, tagged, user({ topics: ['travel'] }))).toEqual(['tagged', 'plain']);
		expect(scoreGap(plain, tagged, user({ learningGoal: 'I want a trip to Paris, hotel and airport' }))).toEqual(['tagged', 'plain']);
		expect(scoreGap(plain, tagged, user())).toEqual(['plain', 'tagged']); // equal scores: id order
	});

	it('speechRateWpm above 145 costs (rate - 145) / 5, at most 18, only for tiers 0 and 1', () => {
		const slow = toRec(card({ id: 'a-slow', speechRateWpm: 140 }));
		const fast = toRec(card({ id: 'a-fast', speechRateWpm: 200 }));
		const mild = toRec(card({ id: 'a-mild', speechRateWpm: 150 }));
		// alphabetical ids would give fast, mild, slow: only the penalty (0, 1, 11) puts them in this order
		expect(rankLessons({ lessons: [fast, mild, slow], vocab: new Map(), user: user(), now: NOW }).map((l) => l.id)).toEqual(['a-slow', 'a-mild', 'a-fast']);
		// tier 2 and up: no penalty, so ids decide again
		const u = user({ languageLevels: { fr: 'B1' } });
		const rec = (id: string, speechRateWpm: number) => toRec(card({ id, difficulty: 'intermediate', speechRateWpm }));
		expect(rankLessons({ lessons: [rec('a-fast', 200), rec('a-slow', 140)], vocab: new Map(), user: u, now: NOW }).map((l) => l.id)).toEqual(['a-fast', 'a-slow']);
	});
});
