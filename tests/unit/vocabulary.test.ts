import { describe, expect, it } from 'vitest';
import {
	VOCABULARY_WRITE_KEYS, buildVocabularyWrite, hasUsableTranslation, normalizeTranslation,
	parseVocabularyItem, vocabularyMatchesLanguage
} from '../../src/lib/domain/vocabulary';
import { DAILY_LOOKUPS_LIMIT, localDateKey, nextDictionaryUsage } from '../../src/lib/domain/usage';
import { calculateSmartXP, currentLevel } from '../../src/lib/domain/xp';

const NOW = new Date('2026-01-10T12:00:00Z');

describe('translation validity', () => {
	it('normalises whitespace and rejects placeholders', () => {
		expect(normalizeTranslation('  a \n b  ')).toBe('a b');
		for (const bad of ['', 'Loading...', 'TRANSLATING...', 'No translation found', 'null', 'undefined', null, undefined]) {
			expect(hasUsableTranslation(bad as string | null)).toBe(false);
		}
		expect(hasUsableTranslation('hello')).toBe(true);
	});
});

describe('parseVocabularyItem (VocabularyItem.fromMap)', () => {
	it('applies defaults and derives dueAt from the legacy intervals', () => {
		const v = parseVocabularyItem({ word: 'hola', status: 3, lastReviewed: '2026-01-01T00:00:00Z' }, 'hola', { now: NOW, userIdFromPath: 'u1' });
		expect(v).toMatchObject({ id: 'hola', userId: 'u1', word: 'hola', baseForm: '', language: '', translation: '', status: 3, timesEncountered: 1 });
		expect(v.dueAt.toISOString()).toBe('2026-01-07T00:00:00.000Z'); // + 6 days
		expect(v.stability).toBe(4.0);
		expect(v.difficulty).toBe(5);
	});
	it('clamps status, accepts Timestamp, epoch ms and ISO strings', () => {
		expect(parseVocabularyItem({ status: 99 }, 'a', { now: NOW }).status).toBe(5);
		expect(parseVocabularyItem({ status: -2 }, 'a', { now: NOW }).status).toBe(0);
		expect(parseVocabularyItem({ createdAt: { seconds: 1700000000, nanoseconds: 0 } }, 'a').createdAt.toISOString()).toBe('2023-11-14T22:13:20.000Z');
		expect(parseVocabularyItem({ createdAt: 1700000000000 }, 'a').createdAt.getTime()).toBe(1700000000000);
		expect(parseVocabularyItem({ lastReviewed: 'junk' }, 'a', { now: NOW }).lastReviewed).toEqual(NOW);
	});
	it('de-duplicates string lists and ignores bad review modes', () => {
		const v = parseVocabularyItem({ inflections: [' a ', 'a', '', 'b'], lastReviewMode: 'nope' }, 'a', { now: NOW });
		expect(v.inflections).toEqual(['a', 'b']);
		expect(v.lastReviewMode).toBe('recognition');
	});
});

describe('vocabularyMatchesLanguage (reader listener filter)', () => {
	it('keeps legacy docs without a language and matches base codes', () => {
		expect(vocabularyMatchesLanguage(undefined, 'fr')).toBe(true);
		expect(vocabularyMatchesLanguage('fr-FR', 'fr')).toBe(true);
		expect(vocabularyMatchesLanguage('FR_fr', 'fr')).toBe(true);
		expect(vocabularyMatchesLanguage('es', 'fr')).toBe(false);
	});
});

describe('vocabulary write field set (reader_screen_web.dart:2630-2653)', () => {
	const base = {
		word: 'Bonjour', baseForm: 'bonjour', language: 'FR_fr', translation: 'Hello', status: 2, xpGained: 7,
		isAutoMark: false, learnedAt: new Date('2026-01-10T12:00:00Z'), sourceVideoUrl: null, timestamp: null, sentenceContext: null
	};
	it('writes exactly the 12 Flutter fields', () => {
		expect(Object.keys(buildVocabularyWrite(base)).sort()).toEqual([...VOCABULARY_WRITE_KEYS].sort());
		expect(VOCABULARY_WRITE_KEYS).toHaveLength(12);
	});
	it('uses increments, server timestamp, raw lesson language and null learnedAt', () => {
		const w = buildVocabularyWrite(base);
		expect(w.xpGained).toEqual({ $increment: 7 });
		expect(w.timesEncountered).toEqual({ $increment: 1 });
		expect(w.lastReviewed).toEqual({ $serverTimestamp: true });
		expect(w.language).toBe('FR_fr');
		expect(w.learnedAt).toEqual({ $timestamp: '2026-01-10T12:00:00.000Z' });
		expect(buildVocabularyWrite({ ...base, learnedAt: null }).learnedAt).toBeNull();
	});
	it('auto-mark increments xpGained by 0', () => {
		expect(buildVocabularyWrite({ ...base, isAutoMark: true }).xpGained).toEqual({ $increment: 0 });
	});
});

describe('dictionary limit transaction (_checkAndIncrementFreeLimit)', () => {
	const today = '2026-01-10';
	it('creates the doc on first use', () => {
		expect(nextDictionaryUsage(null, today)).toEqual({ allowed: true, op: 'set', data: { date: today, count: 1 } });
	});
	it('resets on a new local date', () => {
		expect(nextDictionaryUsage({ date: '2026-01-09', count: 500 }, today)).toEqual({ allowed: true, op: 'set', data: { date: today, count: 1 } });
	});
	it('increments below the limit and blocks at 500', () => {
		expect(nextDictionaryUsage({ date: today, count: 41 }, today)).toEqual({ allowed: true, op: 'update', data: { count: 42 } });
		expect(nextDictionaryUsage({ date: today, count: DAILY_LOOKUPS_LIMIT - 1 }, today)).toMatchObject({ allowed: true });
		expect(nextDictionaryUsage({ date: today, count: DAILY_LOOKUPS_LIMIT }, today)).toEqual({ allowed: false });
	});
	it('tolerates missing fields like Dart (?? "" / ?? 0)', () => {
		expect(nextDictionaryUsage({}, today)).toMatchObject({ allowed: true, op: 'set' });
		expect(nextDictionaryUsage({ date: today }, today)).toEqual({ allowed: true, op: 'update', data: { count: 1 } });
	});
	it('date key is the LOCAL date', () => {
		expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
		expect(localDateKey(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
	});
});

describe('calculateSmartXP', () => {
	const a = { langCode: 'en', userLevel: 'B1 – Intermediate' };
	it('stop words give 1 XP, mastered words 0', () => {
		expect(calculateSmartXP({ ...a, word: 'The', oldStatus: 0, newStatus: 1 })).toBe(1);
		expect(calculateSmartXP({ ...a, word: 'house', oldStatus: 5, newStatus: 5 })).toBe(0);
	});
	it('first encounter = 1 * multiplier + 5; long words weigh more', () => {
		expect(calculateSmartXP({ ...a, word: 'house', oldStatus: 0, newStatus: 1 })).toBe(6);
		expect(calculateSmartXP({ ...a, word: 'extraordinary', oldStatus: 0, newStatus: 1 })).toBe(7); // 13 letters: multiplier 1+.4+.6=2.0, +5 first encounter
	});
	it('beginner stretch bonus', () => {
		expect(calculateSmartXP({ langCode: 'en', userLevel: 'A1 – Newcomer', word: 'extraordinary', oldStatus: 0, newStatus: 1 })).toBe(10); // 7 + 3 beginner stretch
	});
	it('level resolution', () => {
		expect(currentLevel({ currentLanguage: 'FR', languageLevels: { fr: 'a2' } })).toBe('A2 – Elementary');
		expect(currentLevel({})).toBe('A1 – Newcomer');
	});
});
