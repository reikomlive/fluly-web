import { describe, expect, it } from 'vitest';
import { cefrFallback, toCard, toRec } from '../../src/lib/domain/card';
import { lessonTier, parseTier } from '../../src/lib/domain/recommendation';
import { parseLesson } from '../../src/lib/domain/lesson';

// Parity with RecommendationEngine._parseTier / _lessonTier (packages/learning_core/lib/src/recommendation/recommendation_engine.dart:416-433).
describe('parseTier', () => {
	it.each([
		['A1', 0], ['b2', 3], ['C2', 5], ['A1-A2', 0], ['B2/C1', 3], ['level_b1', 2], ['Upper_Intermediate', 3],
		['upper-intermediate', 3], ['Intermediate (B1)', 2], ['  Beginner ', 0], ['native speaker', 5], ['Advanced', 4], ['elementary', 1]
	])('%s -> %s', (v, t) => expect(parseTier(v)).toBe(t));
	it.each(['', 'easy', 'hard', 'x9', 'a3'])('%j does not parse', (v) => expect(parseTier(v)).toBeNull());
	it('null does not parse', () => expect(parseTier(null)).toBeNull());
});

const lesson = (difficulty: unknown, metadata: Record<string, unknown> = {}) =>
	parseLesson({ id: 'x', title: 't', language: 'de', type: 'text', difficulty, metadata, userId: 'u' }, 'x');

describe('cefrRange fallback', () => {
	it('is not carried when the difficulty parses', () => {
		const c = toCard(lesson('B1', { cefrRange: 'A1-A2' }), 'u');
		expect(c.cefrRange).toBeUndefined();
		expect(lessonTier(toRec(c))).toBe(2);
	});
	it('is carried and used when the difficulty does not parse', () => {
		const c = toCard(lesson('', { cefrRange: 'A2-B1' }), 'u');
		expect(c.cefrRange).toBe('A2-B1');
		expect(lessonTier(toRec(c))).toBe(1);
	});
	it('a non string range is read as its Dart toString', () => {
		expect(cefrFallback(lesson('weird', { cefrRange: ['B2', 'C1'] }))).toEqual({ cefrRange: '[B2, C1]' });
	});
	it('stays out when neither parses, or there is no range', () => {
		expect(toCard(lesson('weird', { cefrRange: 'nope' }), 'u').cefrRange).toBeUndefined();
		const c = toCard(lesson('weird'), 'u');
		expect('cefrRange' in c).toBe(false);
		expect(lessonTier(toRec(c))).toBeNull();
	});
});
