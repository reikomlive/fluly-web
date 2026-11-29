import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { optimizeDeck, textContainsForm } from '../../src/lib/domain/deck-optimizer';
import {
	availableModes, dailyQueue, dailyQueueForLanguage, formatInterval, previewIntervalMs, recommendedMode, recordAuthenticEncounter, retrievability, review
} from '../../src/lib/domain/srs';
import { parseVocabularyItem, reviewDocId, vocabularyToMap, type VocabularyItem } from '../../src/lib/domain/vocabulary';

const NOW = new Date(Date.UTC(2026, 7, 9, 12));
const DAY = 86_400_000;
function card(o: Partial<VocabularyItem> & { id?: string } = {}): VocabularyItem {
	// the same defaults as _card() in packages/shared_ui/test/srs_algorithm_test.dart
	return {
		...parseVocabularyItem({}, o.id ?? 'aprender', { now: NOW }),
		id: 'aprender', userId: 'user', word: 'aprender', baseForm: 'aprender', language: 'es', translation: 'to learn', status: 2,
		timesEncountered: 2, lastReviewed: NOW, createdAt: new Date(NOW.getTime() - 30 * DAY), stability: 2, difficulty: 5, reviewCount: 2, dueAt: NOW,
		...o
	};
}

// Golden values are the OUTPUT OF THE REAL DART SRSAlgorithm (fixtures/srs-golden.dart.txt run with `flutter test` in a throwaway package
// that path-depends on packages/learning_core; nothing in the monorepo is written).
describe('review(): numbers match the real Dart srs_algorithm.dart', () => {
	const golden = JSON.parse(readFileSync('tests/unit/fixtures/srs-golden.json', 'utf8')) as Array<{
		input: { difficulty: number; stability: number; reviewCount: number; lapses: number; minutesSinceReview: number; rating: number };
		expected: { difficulty: number; stability: number; intervalMinutes: number; status: number; lapses: number; retrievability: number };
	}>;
	it.each(golden.map((g, i) => [i, g] as const))('case %i', (_i, g) => {
		const i = g.input;
		const c = card({
			difficulty: i.difficulty, stability: i.stability, reviewCount: i.reviewCount, lapses: i.lapses,
			lastReviewed: new Date(NOW.getTime() - i.minutesSinceReview * 60_000)
		});
		expect(retrievability(c, NOW)).toBeCloseTo(g.expected.retrievability, 12);
		const r = review(c, { rating: i.rating, mode: 'recognition', now: NOW });
		expect(r.difficulty).toBeCloseTo(g.expected.difficulty, 12);
		expect(r.stability).toBeCloseTo(g.expected.stability, 10);
		expect(r.difficulty).toBe(g.expected.difficulty); // identical doubles, not just close
		expect(r.stability).toBe(g.expected.stability);
		expect(r.status).toBe(g.expected.status);
		expect(r.lapses).toBe(g.expected.lapses);
		expect((r.dueAt.getTime() - NOW.getTime()) / 60_000).toBe(g.expected.intervalMinutes);
		expect(r.reviewCount).toBe(c.reviewCount + 1);
		expect(r.timesEncountered).toBe(c.timesEncountered + 1);
		expect(r.lastReviewed).toEqual(NOW);
	});
});

describe('adaptive vocabulary scheduling (ported from srs_algorithm_test.dart)', () => {
	it('a successful review updates per-card memory state and due date', () => {
		const c = card({ stability: 2, reviewCount: 3 });
		const r = review(c, { rating: 3, mode: 'listening', now: NOW });
		expect(r.stability).toBeGreaterThan(c.stability);
		expect(r.reviewCount).toBe(4);
		expect(r.reviewModeCounts.listening).toBe(1);
		expect(r.dueAt.getTime()).toBeGreaterThan(NOW.getTime());
		expect(r.lastReviewMode).toBe('listening');
	});
	it('a lapse is scheduled for relearning and tracked', () => {
		const c = card({ stability: 8, reviewCount: 6 });
		const r = review(c, { rating: 1, mode: 'production', now: NOW });
		expect(r.lapses).toBe(1);
		expect(r.stability).toBeLessThan(c.stability);
		expect(r.dueAt).toEqual(new Date(NOW.getTime() + 10 * 60_000));
	});
	it('daily queue respects the limit and excludes suspended cards', () => {
		const cards = Array.from({ length: 12 }, (_, i) =>
			card({ id: String(i), createdAt: new Date(NOW.getTime() - (i + 1) * DAY), dueAt: new Date(NOW.getTime() - (i + 1) * 3_600_000), isSuspended: i === 0 })
		);
		const q = dailyQueue(cards, 5, NOW);
		expect(q).toHaveLength(5);
		expect(q.some((c) => c.isSuspended)).toBe(false);
	});
	it('limit is clamped to 5..100', () => {
		const cards = Array.from({ length: 150 }, (_, i) => card({ id: String(i), dueAt: new Date(NOW.getTime() - 1000) }));
		expect(dailyQueue(cards, 1, NOW)).toHaveLength(5);
		expect(dailyQueue(cards, 1000, NOW)).toHaveLength(100);
	});
	it('language queue matches the review screen eligibility rules', () => {
		const ago = new Date(NOW.getTime() - 3_600_000);
		const queue = dailyQueueForLanguage(
			[
				card({ id: 'due-es', dueAt: ago }),
				card({ id: 'future-es', dueAt: new Date(NOW.getTime() + DAY) }),
				card({ id: 'due-fr', language: 'fr', dueAt: ago }),
				card({ id: 'pending-es', translation: 'Loading...', dueAt: ago }),
				card({ id: 'suspended-es', dueAt: ago, isSuspended: true })
			],
			'Spanish', 10, NOW
		);
		expect(queue.map((c) => c.id)).toEqual(['due-es']);
	});
	it('queue order: reviewed cards by lowest recall, new cards last and oldest first', () => {
		const old = new Date(NOW.getTime() - 20 * DAY);
		const q = dailyQueue(
			[
				card({ id: 'newer', reviewCount: 0, createdAt: new Date(NOW.getTime() - DAY), dueAt: old }),
				card({ id: 'forgot', reviewCount: 3, stability: 1, lastReviewed: new Date(NOW.getTime() - 10 * DAY), dueAt: old }),
				card({ id: 'solid', reviewCount: 3, stability: 30, lastReviewed: new Date(NOW.getTime() - 10 * DAY), dueAt: old }),
				card({ id: 'oldest', reviewCount: 0, createdAt: new Date(NOW.getTime() - 9 * DAY), dueAt: old })
			],
			10, NOW
		);
		expect(q.map((c) => c.id)).toEqual(['forgot', 'solid', 'oldest', 'newer']);
	});
	it('context enables cloze and the least-practised mode is selected', () => {
		const c = card({ reviewCount: 5, sentenceContext: 'Hoy quiero aprender español.', reviewModeCounts: { recognition: 2, listening: 2, production: 2 } });
		expect(availableModes(c)).toContain('cloze');
		expect(recommendedMode(c)).toBe('cloze');
		expect(recommendedMode(card({ reviewCount: 0 }))).toBe('recognition');
		expect(availableModes(card({ sentenceContext: 'Otra cosa distinta.' }))).not.toContain('cloze');
	});
	it('a leech is paused after 8 lapses and 12 reviews with low stability, and the reason is kept when it clears', () => {
		const c = card({ lapses: 7, reviewCount: 11, stability: 0.2 });
		const r = review(c, { rating: 1, mode: 'recognition', now: NOW });
		expect(r.isSuspended).toBe(true);
		expect(r.suspensionReason).toBe('leech_low_value');
		const ok = review({ ...r, isSuspended: false, stability: 5 }, { rating: 3, mode: 'recognition', now: NOW });
		expect(ok.isSuspended).toBe(false);
		expect(ok.suspensionReason).toBe('leech_low_value'); // Dart copyWith keeps the old reason
	});
	it('interval previews and formatting', () => {
		const c = card({ stability: 2, reviewCount: 3 });
		expect(formatInterval(previewIntervalMs(c, 1))).toBe('10m');
		expect(formatInterval(3 * 60_000)).toBe('3m');
		expect(formatInterval(5 * 3_600_000)).toBe('5h');
		expect(formatInterval(10 * DAY)).toBe('10d');
		expect(formatInterval(90 * DAY)).toBe('3mo');
		expect(formatInterval(400 * DAY)).toBe('1.1y');
	});
});

describe('vocabulary deck optimization (ported)', () => {
	it('inflections share a lemma and duplicate cards are suspended', () => {
		const primary = card({ id: 'hablar', word: 'hablar', baseForm: 'hablar', timesEncountered: 5 });
		const dup = card({ id: 'hablo', word: 'hablo', baseForm: 'hablar' });
		const r = optimizeDeck([primary, dup]);
		expect(r.items.find((i) => i.id === 'hablar')!.inflections).toEqual(expect.arrayContaining(['hablar', 'hablo']));
		const d = r.items.find((i) => i.id === 'hablo')!;
		expect(d.isSuspended).toBe(true);
		expect(d.suspensionReason).toBe('duplicate_lemma:hablar');
		expect(r.changedItems.map((i) => i.id).sort()).toEqual(['hablar', 'hablo']);
		expect(optimizeDeck(r.items).changedItems).toEqual([]); // idempotent
	});
	it('authentic matching respects word boundaries', () => {
		expect(textContainsForm('The cat sleeps.', 'cat')).toBe(true);
		expect(textContainsForm('A category.', 'cat')).toBe(false);
		expect(textContainsForm('今日は日本語です', '日本語')).toBe(true);
	});
	it('future authentic context reintroduces a paused leech', () => {
		const c = card({ isSuspended: true, suspensionReason: 'leech_low_value' });
		const e = recordAuthenticEncounter(c, { lessonId: 'episode-42', sentence: 'Hoy quiero aprender español.', audioUrl: 'https://example.com/episode.mp3', timestamp: 12, audioEnd: 18, now: NOW });
		expect(e.isSuspended).toBe(false);
		expect(e.suspensionReason).toBeNull();
		expect(e.recentSourceLessonIds).toContain('episode-42');
		expect(e.sourceAudioUrl).toContain('episode.mp3');
		expect(e.dueAt).toEqual(new Date(NOW.getTime() + 4 * 3_600_000));
		expect(recordAuthenticEncounter(e, { lessonId: 'episode-42', now: NOW })).toBe(e); // same lesson: no change
	});
});

describe('VocabularyItem.toMap()', () => {
	it('writes every field Flutter writes, to the stored doc id', () => {
		const m = vocabularyToMap(card({ word: ' Hablo ' }));
		expect(Object.keys(m).sort()).toEqual(
			['audioEnd', 'authenticEncounterCount', 'baseForm', 'createdAt', 'difficulty', 'dueAt', 'inflections', 'isSuspended', 'language', 'lapses', 'lastEncounteredAt', 'lastReviewMode', 'lastReviewed', 'learnedAt', 'notes', 'recentSourceLessonIds', 'reviewCount', 'reviewModeCounts', 'sentenceContext', 'sourceAudioUrl', 'sourceLessonId', 'sourceVideoUrl', 'stability', 'status', 'suspensionReason', 'timesEncountered', 'timestamp', 'translation', 'userId', 'word'].sort()
		);
		expect(m.dueAt).toEqual({ $timestamp: NOW.toISOString() });
		expect(m.learnedAt).toBeNull();
		expect(reviewDocId(card({ id: 'Hablo_X', word: ' Hablo ' }))).toBe('Hablo_X'); // the stored id, not the lowercased word
		expect(reviewDocId(card({ id: '', word: ' Hablo ' }))).toBe('hablo');
	});
});
