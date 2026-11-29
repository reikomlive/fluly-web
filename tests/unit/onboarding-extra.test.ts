import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ageOn, birthDateStatus, isOldEnough, mustDeleteBlockedAccount, validDate, MINIMUM_AGE } from '../../src/lib/domain/age-gate';
import { MINI_LESSONS } from '../../src/lib/features/auth/mini-lessons-data';
import { findMiniLesson, hasStarterPath } from '../../src/lib/features/auth/mini-lesson';

describe('age gate (age_gate.dart)', () => {
	const now = new Date(2026, 10, 28); // 28 Nov 2026
	it('turns 13 on the birthday, not before', () => {
		expect(ageOn({ year: 2013, month: 11, day: 28 }, now)).toBe(13);
		expect(ageOn({ year: 2013, month: 11, day: 29 }, now)).toBe(12);
		expect(isOldEnough({ year: 2013, month: 11, day: 28 }, now)).toBe(true);
		expect(isOldEnough({ year: 2013, month: 12, day: 1 }, now)).toBe(false);
		expect(ageOn({ year: 2000, month: 12, day: 31 }, now)).toBe(25);
	});
	it('rejects impossible dates', () => {
		expect(validDate(2001, 2, 29)).toBe(false);
		expect(validDate(2000, 2, 29)).toBe(true);
		expect(validDate(2000, 4, 31)).toBe(false);
	});
});

describe('age gate: the screen rules', () => {
	const now = new Date(2026, 10, 28);
	it('uses Flutter\'s minimum age of 13', () => expect(MINIMUM_AGE).toBe(13));
	it('classifies a typed date like the picker plus isOldEnough', () => {
		expect(birthDateStatus({ year: 2000, month: 1, day: 1 }, now)).toBe('ok');
		expect(birthDateStatus({ year: 2013, month: 11, day: 28 }, now)).toBe('ok'); // exactly 13 today
		expect(birthDateStatus({ year: 2013, month: 11, day: 29 }, now)).toBe('under');
		expect(birthDateStatus({ year: 2020, month: 1, day: 1 }, now)).toBe('under');
		expect(birthDateStatus({ year: 2026, month: 11, day: 29 }, now)).toBe('invalid'); // tomorrow: the picker's maximumDate is today
		expect(birthDateStatus({ year: 1899, month: 12, day: 31 }, now)).toBe('invalid'); // minimumDate 1900
		expect(birthDateStatus({ year: 1900, month: 1, day: 1 }, now)).toBe('ok');
		expect(birthDateStatus({ year: 2001, month: 2, day: 30 }, now)).toBe('invalid');
	});
	it('only a brand new account (no level yet) is deleted when blocked', () => {
		expect(mustDeleteBlockedAccount({})).toBe(true);
		expect(mustDeleteBlockedAccount({ fr: 'A1' })).toBe(false);
	});
});

describe('mini-lesson data (generated from the Dart file)', () => {
	const dart = '/Users/mac/projects/fluly_codebase/packages/shared_ui/lib/screens/onboarding/data/onboarding_mini_lessons.dart';
	it.skipIf(!existsSync(dart))('has one entry per Dart MiniLessonData and every quiz index is valid', () => {
		const n = (readFileSync(dart, 'utf8').match(/MiniLessonData\(/g) ?? []).length - 1; // minus the class constructor
		expect(Object.keys(MINI_LESSONS)).toHaveLength(n);
		for (const [code, l] of Object.entries(MINI_LESSONS)) {
			expect(l.correctIndex, code).toBeLessThan(l.options.length);
			expect(l.words.length, code).toBeGreaterThan(0);
			expect(l.phrase.length, code).toBeGreaterThan(0);
		}
	});
	it('finds by alias, exact and regional base code; the starter path is A1/A2 with a lesson only', () => {
		expect(findMiniLesson('TW-AKUA')).toBe(findMiniLesson('tw'));
		expect(findMiniLesson('es-MX')).toBe(findMiniLesson('es'));
		expect(findMiniLesson('xx')).toBeNull();
		expect(hasStarterPath('es', 'A2')).toBe(true);
		expect(hasStarterPath('es', 'B1')).toBe(false);
		expect(hasStarterPath('xx', 'A1')).toBe(false);
	});
});
